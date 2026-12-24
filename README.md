# TikTok Rust

TikTok pour Windows, dans une fenêtre légère écrite en Rust.

L'app affiche le site officiel tiktok.com avec WebView2, le moteur web déjà intégré à Windows. Likes, abonnements et messages sont donc ceux de ton compte, sans copie à synchroniser.

Projet personnel, sans lien avec TikTok ni ByteDance.

## Installer

Télécharge `TikTokRust-Setup-x.y.z.exe` dans la [dernière version](https://github.com/mathisadv-cpu/tiktok-rust/releases/latest) et lance-le. Pas besoin de droits administrateur.

Il faut Windows 10 (1809 ou plus récent) ou Windows 11, en 64 bits. L'installateur n'est pas signé : Windows peut afficher un avertissement au premier lancement.

## Fonctions

- Meilleure version de chaque vidéo choisie d'office (1080p quand elle existe)
- Rendu haute précision par la carte graphique : netteté adaptative, dégradés sans bandes, couleurs inchangées
- Navigation rapide : un cran de molette change de vidéo, animations raccourcies
- Bannières dans l'app et notifications Windows pour les nouveaux messages
- Bandeau flouté sur les profils, fait avec la photo de profil
- Rechargement automatique après une coupure réseau ou un plantage de la page
- Mini-fenêtre toujours visible et mode épuré
- Vitesse de lecture gardée d'une vidéo à l'autre
- Pastille de messages non lus sur l'icône, rappel de pause, taille de l'affichage
- Mise à jour automatique, installée à la fermeture de l'app

| Raccourci | Action |
|---|---|
| Ctrl + , | Paramètres (aussi avec la roue dentée en bas à gauche) |
| Ctrl + M | Messages |
| Ctrl + E | Commentaires |
| Ctrl + H | Mode épuré |
| Ctrl + D | Mini-fenêtre |
| Ctrl + J | Comparer le rendu amélioré et le rendu normal |
| F11 | Plein écran |

La session et les réglages restent sur le PC, dans `%LOCALAPPDATA%\TikTokRust`. En plus de TikTok, l'app contacte seulement GitHub, pour chercher les mises à jour.

## Compiler

Avec [Rust](https://rustup.rs) et [Inno Setup 6](https://jrsoftware.org/isinfo.php) :

```powershell
cargo test
powershell -ExecutionPolicy Bypass -File build.ps1
```

L'installateur arrive dans `dist\`.

## Publier une version

1. Changer `version` dans `Cargo.toml`, puis compiler comme ci-dessus.
2. Créer une version GitHub avec le tag `vX.Y.Z` et y joindre `TikTokRust-Setup-X.Y.Z.exe`.

Les apps installées la trouvent d'elles-mêmes. Elles vérifient l'empreinte SHA-256 donnée par GitHub avant de l'installer.
