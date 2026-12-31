//! Historique des vidéos regardées : un fichier par compte, une vidéo par ligne, jamais envoyé.
//! Il est relu à chaque demande : rien ne reste en mémoire quand le menu est fermé.

use std::{
    collections::HashSet,
    fs,
    io::Write,
    path::{Path, PathBuf},
    time::{SystemTime, UNIX_EPOCH},
};

use serde::{Deserialize, Serialize};

const PAGE: usize = 40;
const KEPT: usize = 2000;
/// Au-delà, le fichier est réécrit sans ses doublons ni ses plus vieilles vidéos.
const MAX_FILE: u64 = 32 * 1024 * 1024;
const MAX_THUMB: usize = 60_000;

#[derive(Debug, Clone, PartialEq, Serialize, Deserialize)]
pub struct Entry {
    pub id: String,
    pub author: String,
    pub name: String,
    pub desc: String,
    /// JPEG en base64, vide si l'image n'a pas pu être lue.
    pub thumb: String,
    /// En millisecondes depuis 1970.
    #[serde(default)]
    pub at: u64,
}

impl Entry {
    /// La page n'est pas de confiance : on ne garde que ce qui a la bonne forme.
    fn checked(mut self) -> Option<Self> {
        let valid = (5..=25).contains(&self.id.len()) && self.id.bytes().all(|b| b.is_ascii_digit());
        if !valid {
            return None;
        }
        self.author.retain(|c| c.is_alphanumeric() || matches!(c, '_' | '.' | '-'));
        for (text, length) in [(&mut self.author, 40), (&mut self.name, 80), (&mut self.desc, 400)] {
            *text = text.chars().take(length).collect();
        }
        if self.thumb.len() > MAX_THUMB || !crate::is_base64(&self.thumb) {
            self.thumb.clear();
        }
        Some(self)
    }

    fn matches(&self, query: &str) -> bool {
        query.is_empty() || [&self.author, &self.name, &self.desc].iter().any(|text| text.to_lowercase().contains(query))
    }
}

#[derive(Debug, Serialize)]
pub struct Page {
    pub query: String,
    pub offset: usize,
    pub entries: Vec<Entry>,
    pub more: bool,
}

pub struct History(PathBuf);

impl History {
    pub fn open(directory: &Path) -> Self {
        let history = Self(directory.join("history.jsonl"));
        if fs::metadata(&history.0).is_ok_and(|file| file.len() > MAX_FILE) {
            let mut entries = history.entries(|_| true, 0, KEPT);
            entries.reverse();
            let _ = history.rewrite(&entries);
        }
        history
    }

    pub fn add(&self, entry: Entry) -> std::io::Result<()> {
        let Some(mut entry) = entry.checked() else { return Ok(()) };
        entry.at = SystemTime::now().duration_since(UNIX_EPOCH).map_or(0, |time| time.as_millis() as u64);
        let mut line = serde_json::to_string(&entry)?;
        line.push('\n');
        fs::OpenOptions::new().create(true).append(true).open(&self.0)?.write_all(line.as_bytes())
    }

    /// De la plus récente à la plus ancienne, chaque vidéo une seule fois.
    fn entries(&self, wanted: impl Fn(&Entry) -> bool, skip: usize, take: usize) -> Vec<Entry> {
        let text = fs::read_to_string(&self.0).unwrap_or_default();
        let mut seen = HashSet::new();
        text.lines()
            .rev()
            .filter_map(|line| serde_json::from_str::<Entry>(line).ok())
            .filter(|entry| seen.insert(entry.id.clone()) && wanted(entry))
            .skip(skip)
            .take(take)
            .collect()
    }

    pub fn page(&self, query: String, offset: usize) -> Page {
        let wanted = query.trim().to_lowercase();
        let mut entries = self.entries(|entry| entry.matches(&wanted), offset, PAGE + 1);
        let more = entries.len() > PAGE;
        entries.truncate(PAGE);
        Page { query, offset, entries, more }
    }

    pub fn remove(&self, id: &str) -> std::io::Result<()> {
        let mut entries = self.entries(|entry| entry.id != id, 0, usize::MAX);
        entries.reverse();
        self.rewrite(&entries)
    }

    pub fn clear(&self) -> std::io::Result<()> {
        if self.0.exists() { fs::remove_file(&self.0) } else { Ok(()) }
    }

    fn rewrite(&self, entries: &[Entry]) -> std::io::Result<()> {
        let mut text = String::new();
        for entry in entries {
            text += &serde_json::to_string(entry)?;
            text.push('\n');
        }
        let temporary = self.0.with_extension("tmp");
        fs::write(&temporary, text)?;
        fs::rename(temporary, &self.0)
    }
}

#[cfg(test)]
mod tests {
    use super::*;

    fn entry(id: &str, desc: &str) -> Entry {
        Entry { id: id.into(), author: "a/../b".into(), name: String::new(), desc: desc.into(), thumb: "<x>".into(), at: 0 }
    }

    #[test]
    fn history_keeps_latest_first_and_searches() {
        let directory = std::env::temp_dir().join(format!("ttr-history-{}", std::process::id()));
        fs::create_dir_all(&directory).unwrap();
        let history = History::open(&directory);
        for (id, desc) in [("11111", "Chat"), ("22222", "Chien"), ("11111", "Chat"), ("x", "refusé")] {
            history.add(entry(id, desc)).unwrap();
        }
        let ids = |page: Page| page.entries.into_iter().map(|e| e.id).collect::<Vec<_>>();
        assert_eq!(ids(history.page(String::new(), 0)), ["11111", "22222"]);
        assert_eq!(ids(history.page(" CHIEN ".into(), 0)), ["22222"]);
        let first = history.page(String::new(), 0).entries.remove(0);
        assert_eq!((first.author.as_str(), first.thumb.as_str()), ("a..b", ""));
        history.remove("11111").unwrap();
        assert_eq!(ids(history.page(String::new(), 0)), ["22222"]);
        for i in 0..PAGE {
            history.add(entry(&format!("{}", 30000 + i), "")).unwrap();
        }
        let page = history.page(String::new(), 0);
        assert!(page.more && page.entries.len() == PAGE);
        assert_eq!(ids(history.page(String::new(), PAGE)), ["22222"]);
        history.clear().unwrap();
        assert!(history.page(String::new(), 0).entries.is_empty());
        fs::remove_dir_all(directory).unwrap();
    }
}
