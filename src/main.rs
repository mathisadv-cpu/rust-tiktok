#![windows_subsystem = "windows"]

mod accounts;
mod capture;
mod history;
mod links;
mod news;
mod notify;
mod persona;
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
    dpi::{LogicalSize, PhysicalPosition},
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
    MemoryUsageLevel, NewWindowResponse, WebContext, WebView, WebViewBuilder, WebViewBuilderExtWindows,
    WebViewExtWindows,
};

pub const APP_NAME: &str = "Rust TikTok";

const PAGE_SCRIPT: &str = concat!(
    "(() => {\n",
    include_str!("scripts/theme.js"),
    include_str!("scripts/history.js"),
    include_str!("scripts/settings.js"),
    include_str!("scripts/gpu.js"),
    include_str!("scripts/model.js"),
    include_str!("scripts/upscale.js"),
    include_str!("scripts/frames.js"),
    include_str!("scripts/clean.js"),
    include_str!("scripts/content.js"),
    include_str!("scripts/contrast.js"),
    include_str!("scripts/enhance.js"),
    include_str!("scripts/feed.js"),
    include_str!("scripts/video.js"),
    include_str!("scripts/motion.js"),
    include_str!("scripts/panel.js"),
    include_str!("scripts/view.js"),
    include_str!("scripts/homestyle.js"),
    include_str!("scripts/home.js"),
    include_str!("scripts/main.js"),
    "})();"
);

/// Réseaux du nettoyage par IA, produits par tools/train. Trop lourds pour chaque page : envoyés à la demande.
const MODELS: [(&str, &str); 6] = [
    ("real-fast", include_str!("models/real-fast.b64")),
    ("real-quality", include_str!("models/real-quality.b64")),
    ("real-ultra", include_str!("models/real-ultra.b64")),
    ("anime-fast", include_str!("models/anime-fast.b64")),
    ("anime-quality", include_str!("models/anime-quality.b64")),
    ("anime-ultra", include_str!("models/anime-ultra.b64")),
];

const MIN_SIZE: LogicalSize<f64> = LogicalSize::new(420.0, 500.0);
/// Taille intérieure de la mini-fenêtre.
const MINI_SIZE: LogicalSize<f64> = LogicalSize::new(320.0, 570.0);
const MINI_MIN_SIZE: LogicalSize<f64> = LogicalSize::new(220.0, 360.0);
/// En dessous de cette largeur, TikTok coupe la page : la mini-fenêtre réduit donc le zoom.
const PAGE_MIN_WIDTH: f64 = 420.0;

const FIRST_UPDATE_CHECK: Duration = Duration::from_secs(15);
const MAX_PICTURE: usize = 12 * 1024 * 1024;
const UPDATE_INTERVAL: Duration = Duration::from_secs(6 * 60 * 60);

/// Messages envoyés par nos scripts. Tout le reste est ignoré.
#[derive(Debug, Deserialize)]
#[serde(tag = "type", rename_all = "kebab-case")]
enum PageMessage {
    Fullscreen,
    Message(ChatMessage),
    /// La page vient de charger et attend les réglages.
    Ready,
    Settings { settings: Box<Settings> },
    CheckUpdate,
    InstallUpdate,
    ClearCache,
    /// Entre dans la mini-fenêtre ou en sort.
    Mini,
    /// La fenêtre des nouveautés a été fermée.
    NewsSeen,
    /// Image de fond, réduite par la page puis encodée en base64.
    SetBackdrop { data: String },
    Unread { count: u32 },
    /// La page a besoin d'un des réseaux de `MODELS`.
    Model { name: String },
    /// Une vidéo vient d'être regardée quelques secondes.
    Watched(history::Entry),
    History { query: String, offset: usize },
    /// Sans identifiant, efface tout.
    ForgetHistory { id: Option<String> },
    SavePicture { name: String, data: String },
    OpenPictures,
    /// Demande le profil personnel du compte ouvert.
    Persona,
    SavePersona { persona: persona::Persona },
    SetPersonaMedia(persona::Media),
    SwitchAccount { id: String },
    AddAccount,
    RemoveAccount { id: String },
    /// Le compte connecté, lu dans la page.
    Profile { name: String, handle: String },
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
    news: &'a news::News,
    accounts: &'a accounts::Accounts,
    fullscreen: bool,
    mini: bool,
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
    Recreate { navigation: u32 },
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

/// Base64, et d'une taille plausible : la page réduit les images avant de les envoyer.
fn is_picture(data: &str) -> bool {
    (1..=MAX_PICTURE).contains(&data.len()) && is_base64(data)
}

pub fn is_base64(data: &str) -> bool {
    data.bytes().all(|b| b.is_ascii_alphanumeric() || matches!(b, b'+' | b'/' | b'='))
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

fn apply_zoom(webview: &Option<WebView>, window: &Window, settings: &Settings, mini: bool) {
    let zoom = if mini {
        let width = window.inner_size().to_logical::<f64>(window.scale_factor()).width;
        (width / PAGE_MIN_WIDTH).clamp(0.4, 1.0)
    } else {
        f64::from(settings.zoom.clamp(50, 200)) / 100.0
    };
    if let Some(webview) = webview {
        let _ = webview.zoom(zoom);
    }
}

/// Petite fenêtre en bas à droite de l'écran, toujours visible.
fn enter_mini(window: &Window) {
    window.set_maximized(false);
    window.set_min_inner_size(Some(MINI_MIN_SIZE));
    window.set_inner_size(MINI_SIZE);
    window.set_always_on_top(true);
    if let Some(area) = platform::work_area(window.hwnd()) {
        let size = window.outer_size();
        let margin = (12.0 * window.scale_factor()) as i32;
        window.set_outer_position(PhysicalPosition::new(
            area.right - size.width as i32 - margin,
            area.bottom - size.height as i32 - margin,
        ));
    }
}

/// Pastille rouge posée sur l'icône de la barre des tâches.
fn badge_icon() -> Option<Icon> {
    const SIZE: i32 = 32;
    let center = (SIZE - 1) as f32 / 2.0;
    let pixels = (0..SIZE * SIZE)
        .flat_map(|i| {
            let (x, y) = ((i % SIZE) as f32 - center, (i / SIZE) as f32 - center);
            let alpha = (14.5 - x.hypot(y)).clamp(0.0, 1.0) * 255.0;
            [0xfe, 0x2c, 0x55, alpha as u8]
        })
        .collect();
    Icon::from_rgba(pixels, SIZE as u32, SIZE as u32).ok()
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
            COREWEBVIEW2_PROCESS_FAILED_KIND_BROWSER_PROCESS_EXITED => AppEvent::Recreate {
                navigation: crash_count.get(),
            },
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
        .with_inner_size(LogicalSize::new(1280.0, 860.0))
        .with_min_inner_size(MIN_SIZE)
        .with_visible(false)
        .build(&event_loop)?;

    let placement_file = data_dir.join("window.txt");
    let maximized = platform::restore_placement(window.hwnd(), &placement_file, false);
    window.set_visible(true);
    if maximized {
        window.set_maximized(true);
    }

    let navigation = Rc::new(Cell::new(0));
    let mut accounts = accounts::Accounts::load(&data_dir);
    let mut history = history::History::open(&accounts.directory());
    let mut persona = persona::Store::open(&accounts.directory());
    let backdrop_file = data_dir.join("backdrop.txt");
    let news_file = data_dir.join("version.txt");
    let mut news = news::News::load(&news_file, data_dir.join("webview").exists());
    let mut context = WebContext::new(Some(accounts.directory().join("webview")));
    let mut webview = Some(build_webview(&window, &mut context, &proxy, &navigation, settings.start_page.url())?);
    apply_zoom(&webview, &window, &settings, false);

    let mut f11 = false;
    let mut page_fullscreen = false;
    let mut minimized = false;
    let mut mini = false;
    let mut unread = 0;
    let mut badge = false;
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
                // En mini-fenêtre, la position normale a été enregistrée à l'entrée.
                if window.fullscreen().is_none() && !mini {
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
                    if let Some(webview) = &webview {
                        // Rend la mémoire à Windows. La page continue de guetter les messages.
                        let level = if minimized && settings.pause_minimized {
                            MemoryUsageLevel::Low
                        } else {
                            MemoryUsageLevel::Normal
                        };
                        let _ = webview.set_memory_usage_level(level);
                    }
                }
                if mini && !minimized {
                    apply_zoom(&webview, &window, &settings, mini);
                }
            }
            Event::WindowEvent { event: WindowEvent::Focused(true), .. } => {
                if let Some(webview) = &webview {
                    let _ = webview.focus();
                }
            }
            Event::UserEvent(event) => {
                let mut refresh = false;
                let mut account_changed = false;
                let mut rebuild = false;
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
                            notify::show(title, &message.preview, settings.notification_sound, move || {
                                let _ = click_proxy
                                    .send_event(AppEvent::OpenConversation(name.clone()));
                            });
                            window.request_user_attention(Some(UserAttentionType::Informational));
                        }
                    }
                    AppEvent::Page(PageMessage::Ready) => {
                        refresh = true;
                        if let Ok(picture) = std::fs::read_to_string(&backdrop_file) {
                            call_page(&webview, "setBackdrop", &picture);
                        }
                    }
                    AppEvent::Page(PageMessage::SetBackdrop { data }) => {
                        if is_picture(&data) && let Err(error) = std::fs::write(&backdrop_file, data) {
                            platform::show_error(&format!("Impossible d'enregistrer l'image :\n{error}"));
                        }
                    }
                    AppEvent::Page(PageMessage::NewsSeen) => {
                        news.mark_seen(&news_file);
                        refresh = true;
                    }
                    AppEvent::Page(PageMessage::Settings { settings: mut new }) => {
                        if new.autostart != settings.autostart {
                            platform::set_autostart(new.autostart);
                            new.autostart = platform::autostart_enabled();
                        }
                        window.set_always_on_top(new.always_on_top || mini);
                        let zoomed = new.zoom != settings.zoom;
                        settings = *new;
                        if zoomed {
                            apply_zoom(&webview, &window, &settings, mini);
                        }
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
                    AppEvent::Page(PageMessage::Unread { count }) => unread = count,
                    AppEvent::Page(PageMessage::Mini) if window.fullscreen().is_some() => {}
                    AppEvent::Page(PageMessage::Mini) => {
                        mini = !mini;
                        if mini {
                            platform::save_placement(window.hwnd(), &placement_file);
                            enter_mini(&window);
                        } else {
                            window.set_always_on_top(settings.always_on_top);
                            window.set_min_inner_size(Some(MIN_SIZE));
                            if platform::restore_placement(window.hwnd(), &placement_file, true) {
                                window.set_maximized(true);
                            }
                        }
                        apply_zoom(&webview, &window, &settings, mini);
                        refresh = true;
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
                            installer = Some(new);
                        }
                        refresh = true;
                    }
                    AppEvent::Page(PageMessage::ClearCache) => {
                        if !webview.as_ref().is_some_and(|w| clear_cache(w, &proxy).is_ok()) {
                            call_page(&webview, "cacheCleared", &false);
                        }
                    }
                    AppEvent::Page(PageMessage::Model { name }) => {
                        if let Some((name, data)) = MODELS.iter().find(|(known, _)| *known == name) {
                            call_page(&webview, "modelLoaded", &serde_json::json!({ "name": name, "data": data }));
                        }
                    }
                    AppEvent::Page(PageMessage::Watched(entry)) => {
                        // Un disque plein ne vaut pas une fenêtre d'erreur à chaque vidéo.
                        if settings.history {
                            let _ = history.add(entry);
                        }
                    }
                    AppEvent::Page(PageMessage::History { query, offset }) => {
                        call_page(&webview, "historyPage", &history.page(query, offset));
                    }
                    AppEvent::Page(PageMessage::ForgetHistory { id }) => {
                        let done = match id {
                            Some(id) => history.remove(&id),
                            None => history.clear(),
                        };
                        if let Err(error) = done {
                            platform::show_error(&format!("Impossible d'effacer l'historique :\n{error}"));
                        }
                    }
                    AppEvent::Page(PageMessage::SavePicture { name, data }) => {
                        let saved = platform::captures_dir(&data_dir)
                            .and_then(|directory| capture::save(&directory, &name, &data).ok());
                        call_page(&webview, "pictureSaved", &saved.is_some());
                    }
                    AppEvent::Page(PageMessage::OpenPictures) => {
                        if let Some(directory) = platform::captures_dir(&data_dir) {
                            platform::open_in_browser(&directory.to_string_lossy());
                        }
                    }
                    AppEvent::Page(PageMessage::Persona) => {
                        call_page(&webview, "setPersona", &persona.load());
                        for media in persona.media() {
                            call_page(&webview, "setPersonaMedia", &media);
                        }
                    }
                    AppEvent::Page(PageMessage::SavePersona { persona: new }) => {
                        if let Err(error) = persona.save(new) {
                            platform::show_error(&format!("Impossible d'enregistrer ton profil :\n{error}"));
                        }
                    }
                    AppEvent::Page(PageMessage::SetPersonaMedia(media)) => {
                        if let Err(error) = persona.set_media(&media) {
                            platform::show_error(&format!("Impossible d'enregistrer l'image :\n{error}"));
                        }
                    }
                    AppEvent::Page(PageMessage::SwitchAccount { id }) => account_changed = accounts.switch(&id),
                    AppEvent::Page(PageMessage::AddAccount) => account_changed = accounts.add(),
                    AppEvent::Page(PageMessage::RemoveAccount { id }) => refresh = accounts.remove(&id),
                    AppEvent::Page(PageMessage::Profile { name, handle }) => refresh = accounts.describe(&name, &handle),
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
                    // La vue fermée lors d'un changement de compte peut le signaler après coup.
                    AppEvent::Recreate { navigation: expected } if expected != navigation.get() => {}
                    AppEvent::Recreate { .. } => rebuild = true,
                }

                if account_changed {
                    history = history::History::open(&accounts.directory());
                    persona = persona::Store::open(&accounts.directory());
                    unread = 0;
                    rebuild = true;
                }
                if rebuild {
                    page_fullscreen = false;
                    webview = None;
                    if account_changed {
                        context = WebContext::new(Some(accounts.directory().join("webview")));
                    }
                    navigation.set(navigation.get().wrapping_add(1));
                    let url = settings.start_page.url();
                    match build_webview(&window, &mut context, &proxy, &navigation, url) {
                        Ok(new) => {
                            webview = Some(new);
                            apply_zoom(&webview, &window, &settings, mini);
                        }
                        Err(_) => {
                            let navigation = navigation.get();
                            send_later(&proxy, Duration::from_secs(3), AppEvent::Recreate { navigation })
                        }
                    }
                }

                let wanted = f11 || page_fullscreen;
                if wanted != window.fullscreen().is_some() {
                    if wanted && !mini {
                        platform::save_placement(window.hwnd(), &placement_file);
                    }
                    window.set_fullscreen(wanted.then_some(Fullscreen::Borderless(None)));
                    refresh = true;
                }
                let badge_wanted = settings.taskbar_badge && unread > 0;
                if badge_wanted != badge {
                    badge = badge_wanted;
                    window.set_overlay_icon(badge_icon().filter(|_| badge).as_ref());
                }
                if refresh {
                    let state = PageState {
                        version: update::VERSION,
                        settings: &settings,
                        update: &status,
                        news: &news,
                        accounts: &accounts,
                        fullscreen: wanted,
                        mini,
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
