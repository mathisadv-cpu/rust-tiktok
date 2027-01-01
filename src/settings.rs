//! Réglages de l'app, enregistrés en JSON dans le dossier de données.

use std::path::Path;

use serde::{Deserialize, Serialize};

#[derive(Debug, Clone, Copy, PartialEq, Eq, Serialize, Deserialize)]
#[serde(rename_all = "lowercase")]
pub enum StartPage {
    Foryou,
    Following,
    Friends,
    Messages,
}

impl StartPage {
    pub fn url(self) -> &'static str {
        match self {
            Self::Foryou => "https://www.tiktok.com/foryou",
            Self::Following => "https://www.tiktok.com/following",
            Self::Friends => "https://www.tiktok.com/friends",
            Self::Messages => "https://www.tiktok.com/messages",
        }
    }
}

#[derive(Debug, Clone, PartialEq, Eq, Serialize, Deserialize)]
#[serde(rename_all = "camelCase", default)]
pub struct Settings {
    pub auto_update: bool,
    /// `classic` ou `beta`, la nouvelle interface avec son menu d'accueil.
    pub interface: String,
    /// Flous et animations de la nouvelle interface.
    pub home_effects: bool,
    pub autostart: bool,
    pub start_page: StartPage,
    pub always_on_top: bool,
    pub pause_minimized: bool,
    pub message_banners: bool,
    pub windows_notifications: bool,
    pub message_preview: bool,
    pub profile_cover: bool,
    /// Ne garde que la vidéo sur les fils.
    pub clean_mode: bool,
    pub hide_progress: bool,
    /// Masque le panneau que TikTok laisse à côté des vidéos ouvertes depuis un profil.
    pub hide_comments: bool,
    /// La vidéo couvre tout le lecteur, quitte à être coupée.
    pub fill_screen: bool,
    pub keep_speed: bool,
    /// Dernière vitesse choisie, en pourcentage.
    pub speed: u16,
    /// Taille de l'affichage, en pourcentage.
    pub zoom: u16,
    /// En minutes, 0 pour jamais.
    pub break_reminder: u16,
    pub taskbar_badge: bool,
    pub notification_sound: bool,
    /// Ne laisse au lecteur que la meilleure version de chaque vidéo.
    pub best_source: bool,
    /// Rendu haute précision par la carte graphique.
    pub enhance: bool,
    /// En pourcentage, 0 pour aucune.
    pub sharpness: u16,
    pub vivid_colors: bool,
    /// Nettoyage de la compression par IA : `off`, `auto`, `fast`, `quality` ou `ultra`.
    pub ai_clean: String,
    /// Réseau utilisé : `auto`, `anime` ou `real`.
    pub ai_content: String,
    /// Le nettoyage s’appuie aussi sur l’image précédente, contre les fourmillements.
    pub ai_multi: bool,
    /// En pourcentage, 0 pour aucun.
    pub local_contrast: u16,
    /// Agrandissement par réseau de neurones : `off`, `auto` ou `always`.
    pub ai_upscale: String,
    /// Images générées : `off`, `x2` à `x8`, `f60` à `f240` ou `screen`. Lu par video.js.
    pub frame_gen: String,
    /// Raccourcit les animations de TikTok ; un cran de molette change de vidéo.
    pub fast_motion: bool,
    /// Nom d'un thème de theme.js, ou `custom`.
    pub theme: String,
    pub custom_background: String,
    pub custom_accent: String,
    /// Fond de l'app : `none`, `gradient`, `video` ou `image`.
    pub backdrop: String,
    /// En pixels.
    pub backdrop_blur: u16,
    /// En pourcentage, comme la transparence.
    pub backdrop_dim: u16,
    pub menu_transparency: u16,
    /// Note les vidéos regardées, sur ce PC seulement.
    pub history: bool,
    /// Retire du fil les diaporamas, les directs et les vidéos qui contiennent ces mots.
    pub filter_photos: bool,
    pub filter_lives: bool,
    pub filter_words: String,
    pub font: String,
    pub corners: String,
}

impl Default for Settings {
    fn default() -> Self {
        Self {
            auto_update: true,
            interface: "classic".into(),
            home_effects: true,
            autostart: false,
            start_page: StartPage::Foryou,
            always_on_top: false,
            pause_minimized: true,
            message_banners: true,
            windows_notifications: true,
            message_preview: true,
            profile_cover: true,
            clean_mode: false,
            hide_progress: false,
            hide_comments: false,
            fill_screen: false,
            keep_speed: false,
            speed: 100,
            zoom: 100,
            break_reminder: 0,
            taskbar_badge: true,
            notification_sound: true,
            best_source: true,
            enhance: true,
            sharpness: 50,
            vivid_colors: false,
            ai_clean: "auto".into(),
            ai_content: "auto".into(),
            ai_multi: true,
            local_contrast: 65,
            ai_upscale: "off".into(),
            frame_gen: "off".into(),
            fast_motion: true,
            theme: "original".into(),
            custom_background: "#101820".into(),
            custom_accent: "#ff7a59".into(),
            backdrop: "none".into(),
            backdrop_blur: 0,
            backdrop_dim: 45,
            menu_transparency: 70,
            history: true,
            filter_photos: false,
            filter_lives: false,
            filter_words: String::new(),
            font: "default".into(),
            corners: "default".into(),
        }
    }
}

impl Settings {
    /// Un fichier absent ou abîmé redonne les réglages par défaut.
    pub fn load(file: &Path) -> Self {
        std::fs::read(file)
            .ok()
            .and_then(|bytes| serde_json::from_slice(&bytes).ok())
            .unwrap_or_default()
    }

    /// Passe par un fichier temporaire : une coupure ne laisse jamais un fichier à moitié écrit.
    pub fn save(&self, file: &Path) -> std::io::Result<()> {
        let temporary = file.with_extension("tmp");
        std::fs::write(&temporary, serde_json::to_vec_pretty(self)?)?;
        std::fs::rename(temporary, file)
    }
}

#[cfg(test)]
mod tests {
    use super::*;

    #[test]
    fn settings_survive_round_trip_and_garbage() {
        let file = std::env::temp_dir().join(format!("ttr-settings-{}.json", std::process::id()));
        let settings = Settings { always_on_top: true, start_page: StartPage::Messages, ..Default::default() };
        settings.save(&file).unwrap();
        assert_eq!(Settings::load(&file), settings);
        // Fichier d'une version plus ancienne : les réglages absents prennent leur défaut.
        std::fs::write(&file, r#"{"autoUpdate":false,"inconnu":1}"#).unwrap();
        assert_eq!(Settings::load(&file), Settings { auto_update: false, ..Default::default() });
        std::fs::write(&file, "{").unwrap();
        assert_eq!(Settings::load(&file), Settings::default());
        std::fs::remove_file(&file).unwrap();
        assert_eq!(Settings::load(&file), Settings::default());
    }
}
