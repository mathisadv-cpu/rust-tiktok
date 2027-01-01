//! Profil personnel de la nouvelle interface : nom, phrase, couleurs, images et GIF.
//! Tout reste sur ce PC, séparé pour chaque compte ; TikTok n'en sait rien.

use std::{fs, io, path::{Path, PathBuf}};

use serde::{Deserialize, Serialize};

/// Environ 15 Mo une fois décodé.
const MAX_MEDIA: usize = 20 * 1024 * 1024;
const KINDS: [&str; 7] =
    ["image/gif", "image/webp", "image/png", "image/jpeg", "image/avif", "video/mp4", "video/webm"];

#[derive(Debug, Clone, Copy, PartialEq, Eq, Serialize, Deserialize)]
#[serde(rename_all = "lowercase")]
pub enum Slot {
    Avatar,
    Banner,
    Background,
}

impl Slot {
    const ALL: [Self; 3] = [Self::Avatar, Self::Banner, Self::Background];

    fn file(self) -> &'static str {
        match self {
            Self::Avatar => "persona-avatar.txt",
            Self::Banner => "persona-banner.txt",
            Self::Background => "persona-background.txt",
        }
    }
}

#[derive(Debug, Clone, PartialEq, Serialize, Deserialize)]
#[serde(default)]
pub struct Persona {
    pub name: String,
    pub bio: String,
    /// Couleurs `#rrggbb`, vides pour celles du thème.
    pub color1: String,
    pub color2: String,
    /// Cadre de l'avatar : `none`, `ring`, `glow` ou `glitch`.
    pub frame: String,
    /// Assombrissement du fond en pourcentage, flou en pixels.
    pub dim: u16,
    pub blur: u16,
}

impl Default for Persona {
    fn default() -> Self {
        Self {
            name: String::new(),
            bio: String::new(),
            color1: String::new(),
            color2: String::new(),
            frame: "ring".into(),
            dim: 45,
            blur: 0,
        }
    }
}

/// Image ou vidéo choisie, en base64.
#[derive(Debug, Clone, PartialEq, Serialize, Deserialize)]
pub struct Media {
    pub slot: Slot,
    pub kind: String,
    /// Vide pour la retirer.
    pub data: String,
}

pub struct Store(PathBuf);

impl Store {
    pub fn open(directory: &Path) -> Self {
        Self(directory.into())
    }

    pub fn load(&self) -> Persona {
        fs::read(self.0.join("persona.json"))
            .ok()
            .and_then(|bytes| serde_json::from_slice(&bytes).ok())
            .unwrap_or_default()
    }

    pub fn save(&self, mut persona: Persona) -> io::Result<()> {
        for (text, length) in [(&mut persona.name, 40), (&mut persona.bio, 160), (&mut persona.frame, 12)] {
            *text = text.chars().filter(|c| !c.is_control()).take(length).collect();
        }
        for color in [&mut persona.color1, &mut persona.color2] {
            let valid = color.len() == 7 && color.starts_with('#') && color.bytes().skip(1).all(|b| b.is_ascii_hexdigit());
            if !valid {
                color.clear();
            }
        }
        persona.dim = persona.dim.min(90);
        persona.blur = persona.blur.min(40);
        self.write("persona.json", &serde_json::to_vec_pretty(&persona)?)
    }

    fn write(&self, name: &str, bytes: &[u8]) -> io::Result<()> {
        let file = self.0.join(name);
        let temporary = file.with_extension("tmp");
        fs::write(&temporary, bytes)?;
        fs::rename(temporary, file)
    }

    pub fn set_media(&self, media: &Media) -> io::Result<()> {
        if media.data.is_empty() {
            return match fs::remove_file(self.0.join(media.slot.file())) {
                Err(error) if error.kind() != io::ErrorKind::NotFound => Err(error),
                _ => Ok(()),
            };
        }
        let valid = KINDS.contains(&media.kind.as_str()) && media.data.len() <= MAX_MEDIA && crate::is_base64(&media.data);
        if !valid {
            return Err(io::ErrorKind::InvalidData.into());
        }
        self.write(media.slot.file(), format!("{};{}", media.kind, media.data).as_bytes())
    }

    pub fn media(&self) -> impl Iterator<Item = Media> {
        Slot::ALL.into_iter().filter_map(|slot| {
            let text = fs::read_to_string(self.0.join(slot.file())).ok()?;
            let (kind, data) = text.split_once(';')?;
            KINDS.contains(&kind).then(|| Media { slot, kind: kind.into(), data: data.into() })
        })
    }
}

#[cfg(test)]
mod tests {
    use super::*;

    #[test]
    fn persona_is_kept_and_checked() {
        let directory = std::env::temp_dir().join(format!("ttr-persona-{}", std::process::id()));
        fs::create_dir_all(&directory).unwrap();
        let store = Store::open(&directory);
        assert_eq!(store.load(), Persona::default());
        let wanted = Persona { name: "N\n".repeat(60), color1: "#FF00aa".into(), color2: "red;}".into(), dim: 500, ..Default::default() };
        store.save(wanted).unwrap();
        let saved = store.load();
        assert_eq!((saved.name.len(), saved.color1.as_str(), saved.color2.as_str(), saved.dim), (40, "#FF00aa", "", 90));

        let media = |kind: &str, data: &str| Media { slot: Slot::Banner, kind: kind.into(), data: data.into() };
        store.set_media(&media("image/gif", "R0lGOA==")).unwrap();
        assert!(store.set_media(&media("image/svg+xml", "AAAA")).is_err());
        assert!(store.set_media(&media("image/gif", "<svg>")).is_err());
        assert_eq!(store.media().collect::<Vec<_>>(), [media("image/gif", "R0lGOA==")]);
        store.set_media(&media("", "")).unwrap();
        store.set_media(&media("", "")).unwrap();
        assert_eq!(store.media().count(), 0);
        fs::remove_dir_all(directory).unwrap();
    }
}
