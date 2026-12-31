//! Captures d'image de la vidéo, reçues de la page en PNG encodé en base64.

use std::{io, path::Path};

const MAX: usize = 60 * 1024 * 1024;
const SIGNATURE: &[u8] = b"\x89PNG\r\n\x1a\n";

fn decode(text: &str) -> Option<Vec<u8>> {
    let text = text.trim_end_matches('=').as_bytes();
    let mut bytes = Vec::with_capacity(text.len() * 3 / 4);
    for group in text.chunks(4) {
        let mut bits = 0u32;
        for i in 0..4 {
            let value = match group.get(i) {
                Some(b @ b'A'..=b'Z') => b - b'A',
                Some(b @ b'a'..=b'z') => b - b'a' + 26,
                Some(b @ b'0'..=b'9') => b - b'0' + 52,
                Some(b'+') => 62,
                Some(b'/') => 63,
                None if i > 1 => 0,
                _ => return None,
            };
            bits = bits << 6 | u32::from(value);
        }
        bytes.extend_from_slice(&bits.to_be_bytes()[1..group.len()]);
    }
    Some(bytes)
}

/// Le nom vient de la page : on n'y laisse rien qui puisse sortir du dossier.
fn file_name(name: &str) -> String {
    let kept: String = name.chars().filter(|c| c.is_alphanumeric() || " -_.@".contains(*c)).take(90).collect();
    format!("TikTok {}", kept.trim_matches(|c| c == ' ' || c == '.'))
}

pub fn save(directory: &Path, name: &str, data: &str) -> io::Result<()> {
    let picture = Some(data)
        .filter(|data| data.len() <= MAX)
        .and_then(decode)
        .filter(|bytes| bytes.starts_with(SIGNATURE))
        .ok_or(io::ErrorKind::InvalidData)?;
    std::fs::create_dir_all(directory)?;
    let name = file_name(name);
    let file = (1..)
        .map(|n| directory.join(if n == 1 { format!("{name}.png") } else { format!("{name} ({n}).png") }))
        .find(|file| !file.exists())
        .ok_or(io::ErrorKind::AlreadyExists)?;
    std::fs::write(file, picture)
}

#[cfg(test)]
mod tests {
    use super::*;

    #[test]
    fn captures_are_decoded_and_confined() {
        assert_eq!(decode("TQ==").unwrap(), b"M");
        assert_eq!(decode("TWE=").unwrap(), b"Ma");
        assert_eq!(decode("TWFuIQ").unwrap(), b"Man!");
        assert!(decode("T").is_none() && decode("a<b>").is_none());
        assert_eq!(file_name("..\\..\\x:y/z.."), "TikTok xyz");
        let directory = std::env::temp_dir().join(format!("ttr-capture-{}", std::process::id()));
        for _ in 0..2 {
            save(&directory, "a", "iVBORw0KGgo=").unwrap();
        }
        assert!(save(&directory, "a", "TWFu").is_err());
        assert_eq!(std::fs::read_dir(&directory).unwrap().count(), 2);
        std::fs::remove_dir_all(directory).unwrap();
    }
}
