//! Plusieurs comptes TikTok : chacun a son dossier, donc sa propre session et son historique.

use std::path::{Path, PathBuf};

use serde::{Deserialize, Serialize};

/// Le compte d'origine, dont les fichiers sont directement dans le dossier de données.
const MAIN: &str = "1";
const MAX: usize = 8;

#[derive(Debug, Clone, PartialEq, Serialize, Deserialize)]
pub struct Account {
    pub id: String,
    /// Vides tant que personne ne s'est connecté.
    pub name: String,
    pub handle: String,
}

#[derive(Debug, Clone, PartialEq, Serialize, Deserialize)]
pub struct Accounts {
    pub active: String,
    pub list: Vec<Account>,
    /// Dossiers à effacer au prochain démarrage : le moteur web les tient encore un moment.
    #[serde(default)]
    removed: Vec<String>,
    #[serde(skip)]
    base: PathBuf,
}

/// Un identifiant sert de nom de dossier : rien d'autre que des chiffres.
fn is_id(id: &str) -> bool {
    (1..=9).contains(&id.len()) && id.bytes().all(|b| b.is_ascii_digit())
}

impl Accounts {
    pub fn load(base: &Path) -> Self {
        let mut accounts = std::fs::read(base.join("accounts.json"))
            .ok()
            .and_then(|bytes| serde_json::from_slice::<Self>(&bytes).ok())
            .unwrap_or(Self { active: MAIN.into(), list: Vec::new(), removed: Vec::new(), base: PathBuf::new() });
        accounts.base = base.into();
        accounts.list.retain(|account| is_id(&account.id));
        if !accounts.has(MAIN) {
            accounts.list.insert(0, Account { id: MAIN.into(), name: String::new(), handle: String::new() });
        }
        if !accounts.has(&accounts.active) {
            accounts.active = MAIN.into();
        }
        let removed = std::mem::take(&mut accounts.removed);
        let count = removed.len();
        accounts.removed = removed
            .into_iter()
            .filter(|id| is_id(id) && id != MAIN && !accounts.has(id))
            .filter(|id| {
                let directory = accounts.folder(id);
                directory.exists() && std::fs::remove_dir_all(directory).is_err()
            })
            .collect();
        if accounts.removed.len() != count {
            accounts.save();
        }
        accounts
    }

    fn save(&self) {
        let file = self.base.join("accounts.json");
        let temporary = file.with_extension("tmp");
        let written = serde_json::to_vec_pretty(self)
            .map_err(std::io::Error::from)
            .and_then(|json| std::fs::write(&temporary, json))
            .and_then(|()| std::fs::rename(temporary, file));
        if let Err(error) = written {
            crate::platform::show_error(&format!("Impossible d'enregistrer les comptes :\n{error}"));
        }
    }

    fn has(&self, id: &str) -> bool {
        self.list.iter().any(|account| account.id == id)
    }

    fn folder(&self, id: &str) -> PathBuf {
        if id == MAIN { self.base.clone() } else { self.base.join("accounts").join(id) }
    }

    /// Le dossier du compte ouvert.
    pub fn directory(&self) -> PathBuf {
        self.folder(&self.active)
    }

    /// Faux si ce compte n'existe pas ou est déjà ouvert.
    pub fn switch(&mut self, id: &str) -> bool {
        if id == self.active || !self.has(id) {
            return false;
        }
        self.active = id.into();
        self.save();
        true
    }

    /// Crée un compte vide et l'ouvre.
    pub fn add(&mut self) -> bool {
        if self.list.len() >= MAX {
            return false;
        }
        // Jamais le numéro d'un dossier qui attend encore d'être effacé.
        let Some(id) = (2..).map(|n: u32| n.to_string()).find(|id| !self.has(id) && !self.removed.contains(id)) else {
            return false;
        };
        self.list.push(Account { id: id.clone(), name: String::new(), handle: String::new() });
        self.switch(&id)
    }

    /// Le compte d'origine et celui qui est ouvert restent.
    pub fn remove(&mut self, id: &str) -> bool {
        if id == MAIN || id == self.active || !self.has(id) {
            return false;
        }
        self.list.retain(|account| account.id != id);
        if std::fs::remove_dir_all(self.folder(id)).is_err() && self.folder(id).exists() {
            self.removed.push(id.into());
        }
        self.save();
        true
    }

    /// La page a lu qui est connecté.
    pub fn describe(&mut self, name: &str, handle: &str) -> bool {
        let short = |text: &str| text.chars().filter(|c| !c.is_control()).take(60).collect::<String>();
        let (name, handle) = (short(name), short(handle));
        let active = self.active.clone();
        let Some(account) = self.list.iter_mut().find(|account| account.id == active) else { return false };
        if account.name == name && account.handle == handle {
            return false;
        }
        (account.name, account.handle) = (name, handle);
        self.save();
        true
    }
}

#[cfg(test)]
mod tests {
    use super::*;

    #[test]
    fn accounts_are_isolated_and_removable() {
        let base = std::env::temp_dir().join(format!("ttr-accounts-{}", std::process::id()));
        std::fs::create_dir_all(&base).unwrap();
        let mut accounts = Accounts::load(&base);
        assert_eq!(accounts.directory(), base);
        assert!(accounts.add());
        assert!(accounts.describe("Nom", "nom") && !accounts.describe("Nom", "nom"));
        let second = accounts.directory();
        assert_eq!(second, base.join("accounts").join("2"));
        std::fs::create_dir_all(&second).unwrap();
        assert_eq!(Accounts::load(&base), accounts);
        assert!(!accounts.remove("2") && !accounts.remove(MAIN) && !accounts.switch("../x"));
        assert!(accounts.switch(MAIN) && accounts.remove("2"));
        assert!(!second.exists() && base.exists() && accounts.list.len() == 1);
        // Un fichier trafiqué ne doit pas faire sortir du dossier de données.
        std::fs::write(base.join("accounts.json"), r#"{"active":"..","list":[{"id":"..","name":"","handle":""}],"removed":["..","1"]}"#).unwrap();
        let accounts = Accounts::load(&base);
        assert!(base.exists() && accounts.active == MAIN && accounts.list.len() == 1);
        std::fs::remove_dir_all(base).unwrap();
    }
}
