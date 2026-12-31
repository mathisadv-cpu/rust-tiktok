//! Petits appels Win32 : instance unique, position de fenêtre, démarrage avec Windows...

use std::path::{Path, PathBuf};

use windows::{
    Win32::{
        Graphics::Gdi::{GetMonitorInfoW, MONITOR_DEFAULTTONEAREST, MONITORINFO, MonitorFromWindow},
        Foundation::{CloseHandle, ERROR_ALREADY_EXISTS, GetLastError, HANDLE, HWND, RECT},
        System::{
            Com::CoTaskMemFree,
            Registry::{
                HKEY_CURRENT_USER, REG_SZ, RRF_RT_REG_SZ, RegDeleteKeyValueW, RegGetValueW,
                RegSetKeyValueW,
            },
            Threading::CreateMutexW,
        },
        UI::{
            Shell::{FOLDERID_Pictures, KF_FLAG_DEFAULT, SHGetKnownFolderPath, ShellExecuteW},
            WindowsAndMessaging::{
                FindWindowW, GetForegroundWindow, GetWindowPlacement, IsIconic, MB_ICONERROR, MB_OK, MessageBoxW,
                SW_HIDE, SW_RESTORE, SW_SHOWMAXIMIZED, SW_SHOWNORMAL, SetForegroundWindow,
                SetWindowPlacement, ShowWindow, WINDOWPLACEMENT,
            },
        },
    },
    core::{HSTRING, PCWSTR, w},
};

/// `TTR_TEST` à la compilation donne une version de test qui cohabite avec l'app installée.
const TEST: bool = option_env!("TTR_TEST").is_some();

pub const WINDOW_CLASS: &str = if TEST { "TikTokRustTestWindow" } else { "TikTokRustMainWindow" };

/// Vérifié aussi par l'installateur (`AppMutex`).
const INSTANCE_MUTEX: PCWSTR =
    if TEST { w!("Local\\TikTokRustTestInstance") } else { w!("Local\\TikTokRustSingleInstance") };

const RUN_KEY: PCWSTR = w!("Software\\Microsoft\\Windows\\CurrentVersion\\Run");
/// Nom aussi connu de l'installateur, qui retire l'entrée à la désinstallation.
const RUN_VALUE: PCWSTR = if TEST { w!("TikTokRustTest") } else { w!("TikTokRust") };

/// Deux instances se disputeraient le même profil : on n'en autorise qu'une.
pub struct SingleInstance(HANDLE);

impl SingleInstance {
    pub fn acquire() -> Option<Self> {
        unsafe {
            let handle = CreateMutexW(None, false, INSTANCE_MUTEX).ok()?;
            let already_running = GetLastError() == ERROR_ALREADY_EXISTS;
            let instance = Self(handle);
            (!already_running).then_some(instance)
        }
    }
}

impl Drop for SingleInstance {
    fn drop(&mut self) {
        let _ = unsafe { CloseHandle(self.0) };
    }
}

pub fn focus_existing_window() {
    unsafe {
        if let Ok(hwnd) = FindWindowW(&HSTRING::from(WINDOW_CLASS), PCWSTR::null()) {
            if IsIconic(hwnd).as_bool() {
                let _ = ShowWindow(hwnd, SW_RESTORE);
            }
            let _ = SetForegroundWindow(hwnd);
        }
    }
}

/// Le focus clavier appartient à la vue web, d'où ce test sur la fenêtre elle-même.
pub fn is_foreground(hwnd: isize) -> bool {
    unsafe { GetForegroundWindow() == HWND(hwnd as _) }
}

pub fn is_minimized(hwnd: isize) -> bool {
    unsafe { IsIconic(HWND(hwnd as _)).as_bool() }
}

pub fn autostart_enabled() -> bool {
    unsafe { RegGetValueW(HKEY_CURRENT_USER, RUN_KEY, RUN_VALUE, RRF_RT_REG_SZ, None, None, None) }
        .is_ok()
}

pub fn set_autostart(enabled: bool) {
    unsafe {
        if !enabled {
            let _ = RegDeleteKeyValueW(HKEY_CURRENT_USER, RUN_KEY, RUN_VALUE);
        } else if let Ok(exe) = std::env::current_exe() {
            let command = HSTRING::from(format!("\"{}\"", exe.display()));
            // Taille en octets, zéro final compris.
            let size = (command.len() as u32 + 1) * 2;
            let data = Some(command.as_ptr().cast());
            let _ = RegSetKeyValueW(HKEY_CURRENT_USER, RUN_KEY, RUN_VALUE, REG_SZ.0, data, size);
        }
    }
}

fn empty_placement() -> WINDOWPLACEMENT {
    WINDOWPLACEMENT {
        length: size_of::<WINDOWPLACEMENT>() as u32,
        ..Default::default()
    }
}

pub fn save_placement(hwnd: isize, file: &Path) {
    let mut placement = empty_placement();
    if unsafe { GetWindowPlacement(HWND(hwnd as _), &mut placement) }.is_ok() {
        let r = placement.rcNormalPosition;
        let maximized = (placement.showCmd == SW_SHOWMAXIMIZED.0 as u32) as i32;
        let line = format!("{} {} {} {} {maximized}", r.left, r.top, r.right, r.bottom);
        let _ = std::fs::write(file, line);
    }
}

fn parse_placement(text: &str) -> Option<(RECT, bool)> {
    let values: Vec<i32> = text
        .split_whitespace()
        .map(|v| v.parse().ok())
        .collect::<Option<_>>()?;
    let [left, top, right, bottom, maximized] = values[..] else { return None };
    (right > left && bottom > top)
        .then_some((RECT { left, top, right, bottom }, maximized == 1))
}

/// Replace la fenêtre, sans la montrer si `visible` est faux, et indique si elle était agrandie.
/// Windows la ramène de lui-même à l'écran si le moniteur d'origine a disparu.
pub fn restore_placement(hwnd: isize, file: &Path, visible: bool) -> bool {
    let Some((rect, maximized)) =
        std::fs::read_to_string(file).ok().and_then(|text| parse_placement(&text))
    else {
        return false;
    };
    let placement = WINDOWPLACEMENT {
        showCmd: if visible { SW_SHOWNORMAL } else { SW_HIDE }.0 as u32,
        rcNormalPosition: rect,
        ..empty_placement()
    };
    let _ = unsafe { SetWindowPlacement(HWND(hwnd as _), &placement) };
    maximized
}

/// Zone de l'écran actuel hors barre des tâches.
pub fn work_area(hwnd: isize) -> Option<RECT> {
    let mut info = MONITORINFO { cbSize: size_of::<MONITORINFO>() as u32, ..Default::default() };
    unsafe {
        let monitor = MonitorFromWindow(HWND(hwnd as _), MONITOR_DEFAULTTONEAREST);
        GetMonitorInfoW(monitor, &mut info).as_bool().then_some(info.rcWork)
    }
}

/// Où vont les captures : « Images », même déplacé par l'utilisateur ou par OneDrive.
pub fn captures_dir(data_dir: &Path) -> Option<PathBuf> {
    if TEST {
        return Some(data_dir.join("captures"));
    }
    unsafe {
        let path = SHGetKnownFolderPath(&FOLDERID_Pictures, KF_FLAG_DEFAULT, None).ok()?;
        let folder = path.to_string().ok();
        CoTaskMemFree(Some(path.0.cast()));
        let pictures = PathBuf::from(folder?);
        let directory = pictures.join(crate::APP_NAME);
        // Les captures de la 1.9.0 étaient rangées sous l'ancien nom de l'app.
        let old = pictures.join("TikTok Rust");
        if old.is_dir() && !directory.exists() {
            let _ = std::fs::rename(old, &directory);
        }
        Some(directory)
    }
}

/// Ouvre une adresse dans le navigateur, ou un dossier dans l'Explorateur.
pub fn open_in_browser(url: &str) {
    unsafe {
        ShellExecuteW(None, w!("open"), &HSTRING::from(url), None, None, SW_SHOWNORMAL);
    }
}

pub fn show_error(message: &str) {
    unsafe {
        MessageBoxW(None, &HSTRING::from(message), &HSTRING::from(crate::APP_NAME), MB_OK | MB_ICONERROR);
    }
}

#[cfg(test)]
mod tests {
    use super::*;

    #[test]
    fn placement_parsing_rejects_garbage() {
        assert!(parse_placement("0 0 800 600 1").is_some_and(|(_, max)| max));
        assert!(parse_placement("-1900 10 -900 600 0").is_some_and(|(_, max)| !max));
        for bad in ["", "1 2 3", "0 0 0 0 0", "a b c d e", "0 0 800 600 1 9"] {
            assert!(parse_placement(bad).is_none(), "{bad}");
        }
    }
}
