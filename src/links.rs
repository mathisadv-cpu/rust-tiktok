//! Décide si un lien s'ouvre dans l'app ou dans le navigateur par défaut.

use wry::http::Uri;

/// Pages de connexion tierces, qui doivent partager la session de l'app.
const LOGIN_HOSTS: &[&str] = &[
    "accounts.google.com",
    "appleid.apple.com",
    "facebook.com",
    "api.twitter.com",
    "x.com",
    "access.line.me",
    "accounts.kakao.com",
    "instagram.com",
];

fn host_matches(host: &str, domain: &str) -> bool {
    host.strip_suffix(domain)
        .is_some_and(|prefix| prefix.is_empty() || prefix.ends_with('.'))
}

pub fn is_web(url: &str) -> bool {
    url.starts_with("https://") || url.starts_with("http://")
}

pub fn is_tiktok(host: &str) -> bool {
    host_matches(host, "tiktok.com")
}

pub fn opens_in_app(url: &str) -> bool {
    // Certaines popups de connexion naissent vides avant d'être redirigées.
    if url.is_empty() || url == "about:blank" {
        return true;
    }
    let Ok(uri) = url.parse::<Uri>() else { return false };
    let Some(host) = uri.host() else { return false };
    let path = uri.path();

    if is_tiktok(host) {
        // tiktok.com/link/... redirige vers un site externe (liens de bio).
        return !path.starts_with("/link/");
    }
    // Sur les réseaux sociaux, seule la connexion reste dans l'app, pas les profils.
    LOGIN_HOSTS.iter().any(|domain| host_matches(host, domain))
        && (host.starts_with("accounts.")
            || host.starts_with("appleid.")
            || host.starts_with("access.")
            || path.contains("oauth")
            || path.contains("login"))
}

#[cfg(test)]
mod tests {
    use super::*;

    #[test]
    fn tiktok_and_logins_stay_in_app() {
        for url in [
            "about:blank",
            "https://www.tiktok.com/messages?lang=fr",
            "https://tiktok.com/@user/video/1#c",
            "https://accounts.google.com/o/oauth2/v2/auth?x=1",
            "https://www.facebook.com/v12.0/dialog/oauth?x=1",
            "https://appleid.apple.com/auth/authorize",
        ] {
            assert!(opens_in_app(url), "{url}");
        }
    }

    #[test]
    fn external_links_leave_the_app() {
        for url in [
            "https://www.tiktok.com/link/v2?target=https%3A%2F%2Fexample.com",
            "https://eviltiktok.com/",
            "https://tiktok.com.evil.net/",
            "https://www.instagram.com/someone",
            "https://example.com/",
            "file:///C:/Windows/notepad.exe",
        ] {
            assert!(!opens_in_app(url), "{url}");
        }
        assert!(!is_web("file:///C:/Windows/notepad.exe"));
    }
}
