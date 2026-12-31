//! Mises à jour depuis les versions publiées sur GitHub.

use std::{
    fs::File,
    io::{self, Read, Write},
    path::{Path, PathBuf},
    process::Command,
    time::Duration,
};

use serde::{Deserialize, Serialize};
use sha2::{Digest, Sha256};
use ureq::{
    Agent,
    tls::{RootCerts, TlsConfig, TlsProvider},
};

pub const VERSION: &str = env!("CARGO_PKG_VERSION");

/// Remplaçable à la compilation, uniquement pour les tests.
const LATEST_RELEASE: &str = match option_env!("TTR_UPDATE_URL") {
    Some(url) => url,
    None => "https://api.github.com/repos/mathisadv-cpu/rust-tiktok/releases/latest",
};
const MAX_SIZE: u64 = 100 * 1024 * 1024;

type Error = Box<dyn std::error::Error + Send + Sync>;

/// État affiché dans les paramètres.
#[derive(Debug, Clone, PartialEq, Eq, Serialize)]
#[serde(tag = "state", rename_all = "lowercase")]
pub enum Status {
    Idle,
    Checking,
    Current,
    Ready { version: String },
    Error,
}

/// Installateur téléchargé et vérifié.
#[derive(Debug, Clone)]
pub struct Installer {
    pub version: String,
    path: PathBuf,
    sha256: String,
}

#[derive(Deserialize)]
struct Release {
    tag_name: String,
    assets: Vec<Asset>,
}

#[derive(Deserialize)]
struct Asset {
    name: String,
    browser_download_url: String,
    digest: Option<String>,
}

fn parse_version(text: &str) -> Option<[u64; 3]> {
    let parts: Vec<u64> = text.split('.').map(|p| p.parse().ok()).collect::<Option<_>>()?;
    parts.try_into().ok()
}

/// Numéro de la version publiée, si elle est plus récente que `current`.
fn newer<'a>(tag: &'a str, current: &str) -> Option<&'a str> {
    let version = tag.strip_prefix('v')?;
    (parse_version(version)? > parse_version(current)?).then_some(version)
}

/// L'app s'appelait « TikTok Rust » jusqu'à la 1.9.0 : les deux noms de fichier sont acceptés.
fn installer_asset<'a>(assets: &'a [Asset], version: &str) -> Option<&'a Asset> {
    ["RustTikTok", "TikTokRust"].iter().find_map(|app| {
        let name = format!("{app}-Setup-{version}.exe");
        assets.iter().find(|asset| asset.name == name)
    })
}

fn hash(file: &Path) -> io::Result<String> {
    let mut hasher = Sha256::new();
    let mut file = File::open(file)?;
    let mut buffer = vec![0; 64 * 1024];
    loop {
        match file.read(&mut buffer)? {
            0 => break,
            count => hasher.update(&buffer[..count]),
        }
    }
    Ok(hasher.finalize().iter().map(|byte| format!("{byte:02x}")).collect())
}

/// Cherche une version plus récente et la télécharge. `None` : l'app est à jour.
/// Bloquant : à appeler hors du fil de l'interface.
pub fn fetch(directory: &Path) -> Result<Option<Installer>, Error> {
    let agent: Agent = Agent::config_builder()
        .tls_config(
            // Le TLS et les certificats de Windows.
            TlsConfig::builder()
                .provider(TlsProvider::NativeTls)
                .root_certs(RootCerts::PlatformVerifier)
                .build(),
        )
        .user_agent("tiktok-rust")
        .timeout_global(Some(Duration::from_secs(300)))
        .timeout_connect(Some(Duration::from_secs(15)))
        .build()
        .into();

    let body = agent.get(LATEST_RELEASE).call()?.into_body().read_to_string()?;
    let release: Release = serde_json::from_str(&body)?;
    let Some(version) = newer(&release.tag_name, VERSION) else {
        // Ménage après une mise à jour réussie.
        let _ = std::fs::remove_dir_all(directory);
        return Ok(None);
    };

    let asset = installer_asset(&release.assets, version).ok_or("installateur absent")?;
    let sha256 = asset
        .digest
        .as_deref()
        .and_then(|digest| digest.strip_prefix("sha256:"))
        .ok_or("empreinte absente")?
        .to_ascii_lowercase();
    let path = directory.join(&asset.name);
    let installer = Installer { version: version.to_owned(), path: path.clone(), sha256 };

    if !installer.is_intact() {
        let _ = std::fs::remove_dir_all(directory);
        std::fs::create_dir_all(directory)?;
        let mut body = agent.get(&asset.browser_download_url).call()?.into_body();
        let partial = path.with_extension("part");
        let mut file = File::create(&partial)?;
        io::copy(&mut body.with_config().limit(MAX_SIZE).reader(), &mut file)?;
        file.flush()?;
        drop(file);
        std::fs::rename(partial, &path)?;
        if !installer.is_intact() {
            let _ = std::fs::remove_file(&path);
            return Err("téléchargement altéré".into());
        }
    }
    Ok(Some(installer))
}

impl Installer {
    fn is_intact(&self) -> bool {
        hash(&self.path).is_ok_and(|found| found == self.sha256)
    }

    /// Lance l'installation silencieuse. L'app doit se fermer juste après.
    pub fn launch(&self, relaunch: bool) -> Result<(), Error> {
        if !self.is_intact() {
            return Err("l'installateur téléchargé a été modifié".into());
        }
        let mut command = Command::new(&self.path);
        command.args(["/VERYSILENT", "/SUPPRESSMSGBOXES", "/NORESTART"]);
        if relaunch {
            command.arg("/RELAUNCH=1");
        }
        command.spawn()?;
        Ok(())
    }
}

#[cfg(test)]
mod tests {
    use super::*;

    #[test]
    fn only_newer_versions_are_offered() {
        assert_eq!(newer("v1.10.0", "1.9.3"), Some("1.10.0"));
        assert_eq!(newer("v2.0.0", "1.9.3"), Some("2.0.0"));
        for tag in ["v1.9.3", "v1.9.2", "v0.10.0", "1.10.0", "v1.10", "v1.10.0-beta", "v1.10.0/..", ""] {
            assert_eq!(newer(tag, "1.9.3"), None, "{tag}");
        }
    }

    #[test]
    fn installer_is_found_under_both_names() {
        let asset = |name: &str| Asset { name: name.into(), browser_download_url: String::new(), digest: None };
        let found = |names: &[&str]| {
            let assets: Vec<_> = names.iter().map(|name| asset(name)).collect();
            installer_asset(&assets, "1.9.1").map(|asset| asset.name.clone())
        };
        let (new, old) = ("RustTikTok-Setup-1.9.1.exe", "TikTokRust-Setup-1.9.1.exe");
        assert_eq!(found(&[old, new]).as_deref(), Some(new));
        assert_eq!(found(&[old]).as_deref(), Some(old));
        assert_eq!(found(&["RustTikTok-Setup-1.9.0.exe", "..\\x.exe"]), None);
    }

    #[test]
    fn modified_installer_is_refused() {
        let path = std::env::temp_dir().join(format!("ttr-installer-{}.exe", std::process::id()));
        std::fs::write(&path, "abc").unwrap();
        let installer = Installer {
            version: "9.9.9".into(),
            path: path.clone(),
            sha256: "ba7816bf8f01cfea414140de5dae2223b00361a396177a9cb410ff61f20015ad".into(),
        };
        assert!(installer.is_intact());
        std::fs::write(&path, "abd").unwrap();
        assert!(!installer.is_intact() && installer.launch(false).is_err());
        std::fs::remove_file(&path).unwrap();
        assert!(!installer.is_intact());
    }
}
