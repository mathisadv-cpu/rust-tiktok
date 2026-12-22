#![windows_subsystem = "windows"]

mod links;
mod notify;
mod platform;
mod settings;
mod update;

use std::{
    cell::Cell,
    path::{Path, PathBuf},
    rc::Rc,
    time::Duration,
};

use serde::{Deserialize, Serialize};
use settings::Settings;
use tao::{
    event::{Event, WindowEvent},
    event_loop::{ControlFlow, EventLoop, EventLoopBuilder, EventLoopProxy},
    platform::windows::{IconExtWindows, WindowBuilderExtWindows, WindowExtWindows},
    window::{Fullscreen, Icon, Theme, UserAttentionType, Window, WindowBuilder},
};
use webview2_com::{
    ClearBrowsingDataCompletedHandler, ContainsFullScreenElementChangedEventHandler, Microsoft::Web::WebView2::Win32::*,
    NavigationCompletedEventHandler, ProcessFailedEventHandler,
};
use windows::core::Interface;
use wry::{
    NewWindowResponse, WebContext, WebView, WebViewBuilder, WebViewBuilderExtWindows,
    WebViewExtWindows,
};

pub const APP_NAME: &str = "TikTok Rust";

const PAGE_SCRIPT: &str = concat!(
    "(() => {\n",
    include_str!("scripts/settings.js"),
    include_str!("scripts/main.js"),
    "})();"
);

const FIRST_UPDATE_CHECK: Duration = Duration::from_secs(15);
const UPDATE_INTERVAL: Duration = Duration::from_secs(6 * 60 * 60);

/// Messages envoyés par nos scripts. Tout le reste est ignoré.
#[derive(Debug, Deserialize)]
#[serde(tag = "type", rename_all = "kebab-case")]
enum PageMessage {
    Fullscreen,
    Message(ChatMessage),
    /// La page vient de charger et attend les réglages.
    Ready,
    Settings { settings: Settings },
    CheckUpdate,
    InstallUpdate,
    ClearCache,
}

#[derive(Debug, Clone, Serialize, Deserialize)]
pub struct ChatMessage {
    /// Vide si l'expéditeur n'a pas pu être lu.
    name: String,
    preview: String,
    avatar: String,
}

/// Ce que le panneau de paramètres affiche.
#[derive(Serialize)]
struct PageState<'a> {
    version: &'static str,
    settings: &'a Settings,
    update: &'a update::Status,
    fullscreen: bool,
}

#[derive(Debug)]
enum AppEvent {
    Page(PageMessage),
    /// Clic sur une notification Windows.
    OpenConversation(String),
    /// La page est entrée ou sortie du plein écran (bouton du lecteur).
    PageFullscreen(bool),
    /// Recharge, sauf si une autre navigation a eu lieu depuis.
    Reload { navigation: u32 },
    /// Recherche périodique, ignorée si la mise à jour automatique est coupée.
    AutoUpdate,
    /// `Ok(None)` : déjà à jour. `Err` : échec, réseau le plus souvent.
    UpdateResult(Result<Option<update::Installer>, ()>),
    CacheCleared(bool),
    /// Le moteur web entier s'est arrêté : il faut recréer la vue.
    Recreate,
}

fn send_later(proxy: &EventLoopProxy<AppEvent>, delay: Duration, event: AppEvent) {
    let proxy = proxy.clone();
    std::thread::spawn(move || {
        std::thread::sleep(delay);
        let _ = proxy.send_event(event);
    });
}

fn ipc_handler(proxy: &EventLoopProxy<AppEvent>) -> impl Fn(wry::http::Request<String>) + 'static {
    let proxy = proxy.clone();
    move |request| {
        // Une page de connexion tierce n'a pas à piloter l'app.
        if !request.uri().host().is_some_and(links::is_tiktok) {
            return;
        }
        if let Ok(message) = serde_json::from_str(request.body()) {
            let _ = proxy.send_event(AppEvent::Page(message));
        }
    }
}

/// Appelle une fonction de `scripts/main.js` ; l'argument passe en JSON, donc échappé.
fn call_page(webview: &Option<WebView>, function: &str, argument: &impl Serialize) {
    if let (Some(webview), Ok(json)) = (webview, serde_json::to_string(argument)) {
        let _ = webview.evaluate_script(&format!("window.__ttr?.{function}({json})"));
    }
}

fn is_network_error(args: &ICoreWebView2NavigationCompletedEventArgs) -> bool {
    let mut status = COREWEBVIEW2_WEB_ERROR_STATUS::default();
    unsafe { args.WebErrorStatus(&mut status) }.is_ok()
        && [
            COREWEBVIEW2_WEB_ERROR_STATUS_SERVER_UNREACHABLE,
            COREWEBVIEW2_WEB_ERROR_STATUS_TIMEOUT,
            COREWEBVIEW2_WEB_ERROR_STATUS_CONNECTION_ABORTED,
            COREWEBVIEW2_WEB_ERROR_STATUS_CONNECTION_RESET,
            COREWEBVIEW2_WEB_ERROR_STATUS_DISCONNECTED,
            COREWEBVIEW2_WEB_ERROR_STATUS_CANNOT_CONNECT,
            COREWEBVIEW2_WEB_ERROR_STATUS_HOST_NAME_NOT_RESOLVED,
        ]
        .contains(&status)
}

fn check_update(proxy: &EventLoopProxy<AppEvent>, data_dir: &Path) {
    let proxy = proxy.clone();
    let directory = data_dir.join("updates");
    std::thread::spawn(move || {
        let result = update::fetch(&directory).map_err(|_| ());
        let _ = proxy.send_event(AppEvent::UpdateResult(result));
    });
}

/// Vide les fichiers temporaires, sans toucher aux cookies ni donc à la connexion.
fn clear_cache(webview: &WebView, proxy: &EventLoopProxy<AppEvent>) -> windows::core::Result<()> {
    let proxy = proxy.clone();
    let kinds = COREWEBVIEW2_BROWSING_DATA_KINDS(
        COREWEBVIEW2_BROWSING_DATA_KINDS_DISK_CACHE.0
            | COREWEBVIEW2_BROWSING_DATA_KINDS_CACHE_STORAGE.0,
    );
    let done = ClearBrowsingDataCompletedHandler::create(Box::new(move |result| {
        let _ = proxy.send_event(AppEvent::CacheCleared(result.is_ok()));
        Ok(())
    }));
    unsafe {
        webview
            .webview()
            .cast::<ICoreWebView2_13>()?
            .Profile()?
            .cast::<ICoreWebView2Profile2>()?
            .ClearBrowsingData(kinds, &done)
    }
}

fn build_webview(
    window: &Window,
    context: &mut WebContext,
    proxy: &EventLoopProxy<AppEvent>,
    navigation: &Rc<Cell<u32>>,
    url: &str,
) -> Result<WebView, Box<dyn std::error::Error>> {
    let webview = WebViewBuilder::new_with_web_context(context)
        .with_url(url)
        .with_background_color((0, 0, 0, 255))
        .with_theme(wry::Theme::Dark)
        .with_autoplay(true)
        .with_hotkeys_zoom(true)
        .with_initialization_script_for_main_only(PAGE_SCRIPT, true)
        .with_ipc_handler(ipc_handler(proxy))
        .with_new_window_req_handler(|url, _| {
            if links::opens_in_app(&url) {
                // Fenêtre standard WebView2 : même session, connexion Google & co. comprise.
                NewWindowResponse::Allow
            } else {
                if links::is_web(&url) {
                    platform::open_in_browser(&url);
                }
                NewWindowResponse::Deny
            }
        })
        .build(window)?;

    watch_webview(&webview, proxy, navigation)?;
    Ok(webview)
}

/// Branche la reprise automatique (coupure réseau, plantage) et le plein écran du lecteur.
fn watch_webview(
    webview: &WebView,
    proxy: &EventLoopProxy<AppEvent>,
    navigation: &Rc<Cell<u32>>,
) -> windows::core::Result<()> {
    let core = webview.webview();
    let mut token = 0;

    let nav_proxy = proxy.clone();
    let nav_count = navigation.clone();
    let on_navigation = NavigationCompletedEventHandler::create(Box::new(move |_, args| {
        nav_count.set(nav_count.get().wrapping_add(1));
        if args.is_some_and(|args| is_network_error(&args)) {
            let navigation = nav_count.get();
            send_later(&nav_proxy, Duration::from_secs(4), AppEvent::Reload { navigation });
        }
        Ok(())
    }));

    let crash_proxy = proxy.clone();
    let crash_count = navigation.clone();
    let on_crash = ProcessFailedEventHandler::create(Box::new(move |_, args| {
        let Some(args) = args else { return Ok(()) };
        let mut kind = COREWEBVIEW2_PROCESS_FAILED_KIND::default();
        unsafe { args.ProcessFailedKind(&mut kind)? };
        // Les autres processus (GPU, audio...) sont relancés par WebView2 lui-même.
        let event = match kind {
            COREWEBVIEW2_PROCESS_FAILED_KIND_BROWSER_PROCESS_EXITED => AppEvent::Recreate,
            COREWEBVIEW2_PROCESS_FAILED_KIND_RENDER_PROCESS_EXITED => AppEvent::Reload {
                navigation: crash_count.get(),
            },
            _ => return Ok(()),
        };
        send_later(&crash_proxy, Duration::from_secs(1), event);
        Ok(())
    }));

    let fs_proxy = proxy.clone();
    let on_fullscreen =
        ContainsFullScreenElementChangedEventHandler::create(Box::new(move |sender, _| {
            if let Some(sender) = sender {
                let mut active = windows::core::BOOL::default();
                unsafe { sender.ContainsFullScreenElement(&mut active)? };
                let _ = fs_proxy.send_event(AppEvent::PageFullscreen(active.as_bool()));
            }
            Ok(())
        }));

    unsafe {
        core.add_NavigationCompleted(&on_navigation, &mut token)?;
        core.add_ProcessFailed(&on_crash, &mut token)?;
        core.add_ContainsFullScreenElementChanged(&on_fullscreen, &mut token)?;
    }
    Ok(())
}

fn run(
    data_dir: PathBuf,
    instance: platform::SingleInstance,
) -> Result<(), Box<dyn std::error::Error>> {
    let event_loop: EventLoop<AppEvent> = EventLoopBuilder::with_user_event().build();
    let proxy = event_loop.create_proxy();

    let settings_file = data_dir.join("settings.json");
    let mut settings = Settings::load(&settings_file);
    // Le registre fait foi : l'entrée a pu être retirée depuis Windows.
    settings.autostart = platform::autostart_enabled();

    let window = WindowBuilder::new()
        .with_title(APP_NAME)
        .with_always_on_top(settings.always_on_top)
        .with_window_classname(platform::WINDOW_CLASS)
        .with_window_icon(Icon::from_resource(1, None).ok())
        .with_theme(Some(Theme::Dark))
        .with_background_color((0, 0, 0, 255))
        .with_inner_size(tao::dpi::LogicalSize::new(1280.0, 860.0))
        .with_min_inner_size(tao::dpi::LogicalSize::new(420.0, 500.0))
        .with_visible(false)
        .build(&event_loop)?;

    let placement_file = data_dir.join("window.txt");
    let maximized = platform::restore_placement(window.hwnd(), &placement_file);
    window.set_visible(true);
    if maximized {
        window.set_maximized(true);
    }

    let navigation = Rc::new(Cell::new(0));
    let mut context = WebContext::new(Some(data_dir.join("webview")));
    let mut webview = Some(build_webview(&window, &mut context, &proxy, &navigation, settings.start_page.url())?);

    let mut f11 = false;
    let mut page_fullscreen = false;
    let mut minimized = false;
    let mut instance = Some(instance);
    let mut status = update::Status::Idle;
    let mut installer: Option<update::Installer> = None;

    let timer = proxy.clone();
    std::thread::spawn(move || {
        std::thread::sleep(FIRST_UPDATE_CHECK);
        while timer.send_event(AppEvent::AutoUpdate).is_ok() {
            std::thread::sleep(UPDATE_INTERVAL);
        }
    });

    event_loop.run(move |event, _, control_flow| {
        *control_flow = ControlFlow::Wait;
        let install_now =
            matches!(event, Event::UserEvent(AppEvent::Page(PageMessage::InstallUpdate)))
                && installer.is_some();
        match event {
            _ if install_now
                || matches!(event, Event::WindowEvent { event: WindowEvent::CloseRequested, .. }) =>
            {
                if window.fullscreen().is_none() {
                    platform::save_placement(window.hwnd(), &placement_file);
                }
                // Fermeture propre du moteur, pour que la session soit bien écrite sur disque.
                webview = None;
                // L'installateur refuse de démarrer tant que l'app paraît ouverte.
                drop(instance.take());
                if let Some(installer) = installer.take()
                    && (install_now || settings.auto_update)
                    && let Err(error) = installer.launch(install_now)
                    && install_now
                {
                    platform::show_error(&format!("La mise à jour a échoué :\n{error}"));
                }
                *control_flow = ControlFlow::Exit;
            }
            Event::WindowEvent { event: WindowEvent::Resized(_), .. } => {
                let now = platform::is_minimized(window.hwnd());
                if now != minimized {
                    minimized = now;
                    call_page(&webview, "setMinimized", &minimized);
                }
            }
            Event::WindowEvent { event: WindowEvent::Focused(true), .. } => {
                if let Some(webview) = &webview {
                    let _ = webview.focus();
                }
            }
            Event::UserEvent(event) => {
                let mut refresh = false;
                match event {
                    AppEvent::Page(PageMessage::Fullscreen) if page_fullscreen => {
                        f11 = false;
                        if let Some(webview) = &webview {
                            let _ = webview.evaluate_script("document.exitFullscreen()");
                        }
                    }
                    AppEvent::Page(PageMessage::Fullscreen) => f11 = !f11,
                    AppEvent::Page(PageMessage::Message(mut message)) => {
                        if !settings.message_preview {
                            message.preview = "Nouveau message".into();
                        }
                        if platform::is_foreground(window.hwnd()) {
                            if settings.message_banners {
                                call_page(&webview, "showMessage", &message);
                            }
                        } else if settings.windows_notifications {
                            let click_proxy = proxy.clone();
                            let name = message.name.clone();
                            let title = if name.is_empty() { APP_NAME } else { &message.name };
                            notify::show(title, &message.preview, move || {
                                let _ = click_proxy
                                    .send_event(AppEvent::OpenConversation(name.clone()));
                            });
                            window.request_user_attention(Some(UserAttentionType::Informational));
                        }
                    }
                    AppEvent::Page(PageMessage::Ready) => refresh = true,
                    AppEvent::Page(PageMessage::Settings { settings: mut new }) => {
                        if new.autostart != settings.autostart {
                            platform::set_autostart(new.autostart);
                            new.autostart = platform::autostart_enabled();
                        }
                        window.set_always_on_top(new.always_on_top);
                        settings = new;
                        if let Err(error) = settings.save(&settings_file) {
                            platform::show_error(&format!(
                                "Impossible d'enregistrer les paramètres :\n{error}"
                            ));
                        }
                        refresh = true;
                    }
                    AppEvent::Page(PageMessage::CheckUpdate) | AppEvent::AutoUpdate => {
                        let automatic = matches!(event, AppEvent::AutoUpdate);
                        if (!automatic || settings.auto_update)
                            && status != update::Status::Checking
                            && installer.is_none()
                        {
                            status = update::Status::Checking;
                            check_update(&proxy, &data_dir);
                            refresh = true;
                        }
                    }
                    // Sans installateur prêt, il n'y a rien à faire.
                    AppEvent::Page(PageMessage::InstallUpdate) => {}
                    AppEvent::UpdateResult(result) => {
                        status = match &result {
                            Ok(Some(new)) => update::Status::Ready { version: new.version.clone() },
                            Ok(None) => update::Status::Current,
                            Err(()) => update::Status::Error,
                        };
                        if let Ok(Some(new)) = result {
                            call_page(&webview, "showUpdate", &new.version);
                            installer = Some(new);
                        }
                        refresh = true;
                    }
                    AppEvent::Page(PageMessage::ClearCache) => {
                        if !webview.as_ref().is_some_and(|w| clear_cache(w, &proxy).is_ok()) {
                            call_page(&webview, "cacheCleared", &false);
                        }
                    }
                    AppEvent::CacheCleared(ok) => call_page(&webview, "cacheCleared", &ok),
                    AppEvent::OpenConversation(name) => {
                        window.set_minimized(false);
                        window.set_focus();
                        call_page(&webview, "openConversation", &name);
                    }
                    AppEvent::PageFullscreen(active) => page_fullscreen = active,
                    AppEvent::Reload { navigation: expected } => {
                        if expected == navigation.get()
                            && let Some(webview) = &webview
                        {
                            let _ = webview.reload();
                        }
                    }
                    AppEvent::Recreate => {
                        page_fullscreen = false;
                        webview = None;
                        let url = settings.start_page.url();
                        match build_webview(&window, &mut context, &proxy, &navigation, url) {
                            Ok(new) => webview = Some(new),
                            Err(_) => {
                                send_later(&proxy, Duration::from_secs(3), AppEvent::Recreate)
                            }
                        }
                    }
                }

                let wanted = f11 || page_fullscreen;
                if wanted != window.fullscreen().is_some() {
                    if wanted {
                        platform::save_placement(window.hwnd(), &placement_file);
                    }
                    window.set_fullscreen(wanted.then_some(Fullscreen::Borderless(None)));
                    refresh = true;
                }
                if refresh {
                    let state = PageState {
                        version: update::VERSION,
                        settings: &settings,
                        update: &status,
                        fullscreen: wanted,
                    };
                    call_page(&webview, "setState", &state);
                }
            }
            _ => {}
        }
    })
}

fn main() {
    let Some(instance) = platform::SingleInstance::acquire() else {
        platform::focus_existing_window();
        return;
    };

    notify::register();
    let result = std::env::var_os("LOCALAPPDATA")
        .ok_or_else(|| "variable LOCALAPPDATA introuvable".into())
        .and_then(|base| {
            let data_dir = Path::new(&base).join("TikTokRust");
            std::fs::create_dir_all(&data_dir)?;
            run(data_dir, instance)
        });
    if let Err(error) = result {
        platform::show_error(&format!("Impossible de démarrer {APP_NAME} :\n{error}"));
    }
}
