//! Nouveautés affichées au premier lancement qui suit une mise à jour.

use std::path::Path;

use serde::Serialize;

const CHANGELOG: &str = include_str!("../CHANGELOG.md");
const VERSION: &str = env!("CARGO_PKG_VERSION");

#[derive(Debug, Clone, PartialEq, Eq, Serialize)]
pub struct Release {
    version: &'static str,
    /// Titre et explication de chaque nouveauté.
    items: Vec<(&'static str, &'static str)>,
}

#[derive(Debug, Serialize)]
pub struct News {
    /// Vrai tant que la fenêtre n'a pas été fermée une fois.
    pub unseen: bool,
    releases: Vec<Release>,
}

fn releases() -> impl Iterator<Item = Release> {
    CHANGELOG.split("\n## ").skip(1).map(|section| {
        let (version, body) = section.split_once('\n').unwrap_or((section, ""));
        let items = body
            .lines()
            .filter_map(|line| line.strip_prefix("- **")?.split_once("** : "))
            .collect();
        Release { version: version.trim(), items }
    })
}

/// Ce qui est arrivé depuis `seen`, du plus récent au plus ancien. À défaut, la dernière version seule.
fn since(seen: Option<&str>) -> Vec<Release> {
    let all: Vec<_> = releases().collect();
    let count = all.iter().position(|r| Some(r.version) == seen).unwrap_or(1).max(1);
    all.into_iter().take(count).collect()
}

impl News {
    /// `known_user` : l'app a déjà servi sur ce PC. Une première installation n'a rien à annoncer.
    pub fn load(file: &Path, known_user: bool) -> Self {
        let seen = std::fs::read_to_string(file).ok();
        let seen = seen.as_deref().map(str::trim);
        let news = Self { unseen: known_user && seen != Some(VERSION), releases: since(seen) };
        if !known_user {
            let _ = std::fs::write(file, VERSION);
        }
        news
    }

    pub fn mark_seen(&mut self, file: &Path) {
        self.unseen = false;
        let _ = std::fs::write(file, VERSION);
    }
}

#[cfg(test)]
mod tests {
    use super::*;

    #[test]
    fn current_version_is_described() {
        let latest = releases().next().unwrap();
        assert_eq!(latest.version, VERSION, "CHANGELOG.md doit commencer par la version de Cargo.toml");
        assert!(!latest.items.is_empty());
    }

    #[test]
    fn every_line_is_readable() {
        let lines = CHANGELOG.lines().filter(|line| line.starts_with("- ")).count();
        assert_eq!(releases().map(|r| r.items.len()).sum::<usize>(), lines);
    }

    #[test]
    fn skipped_versions_are_listed() {
        let versions = |seen| since(seen).iter().map(|r| r.version).collect::<Vec<_>>();
        assert_eq!(versions(None), [VERSION]);
        assert_eq!(versions(Some(VERSION)), [VERSION]);
        assert!(versions(Some("1.5.0")).ends_with(&["1.6.0"]));
    }

    #[test]
    fn shown_once_after_an_update_only() {
        let file = std::env::temp_dir().join(format!("ttr-news-{}.txt", std::process::id()));
        let _ = std::fs::remove_file(&file);
        let mut news = News::load(&file, true);
        assert!(news.unseen);
        news.mark_seen(&file);
        assert!(!News::load(&file, true).unseen);
        std::fs::write(&file, "1.5.0").unwrap();
        assert!(News::load(&file, true).unseen);
        std::fs::remove_file(&file).unwrap();
        assert!(!News::load(&file, false).unseen);
        assert!(!News::load(&file, true).unseen);
        std::fs::remove_file(&file).unwrap();
    }
}
