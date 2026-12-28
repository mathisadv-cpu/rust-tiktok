# TikTok Rust

TikTok pour Windows, dans une fenêtre légère écrite en Rust, et pour Android.

L'app affiche le site officiel tiktok.com avec WebView2, le moteur web déjà intégré à Windows. Likes, abonnements et messages sont donc ceux de ton compte, sans copie à synchroniser.

Projet personnel, sans lien avec TikTok ni ByteDance.

## Installer sur Windows

Télécharge `TikTokRust-Setup-x.y.z.exe` dans la [dernière version](https://github.com/mathisadv-cpu/tiktok-rust/releases/latest) et lance-le. Pas besoin de droits administrateur.

Il faut Windows 10 (1809 ou plus récent) ou Windows 11, en 64 bits. L'installateur n'est pas signé : Windows peut afficher un avertissement au premier lancement.

## Installer sur Android

Télécharge `TikTokRust-Android-x.y.z.apk` dans la [dernière version](https://github.com/mathisadv-cpu/tiktok-rust/releases/latest) depuis ton téléphone et ouvre-le. Android demande d'autoriser l'installation depuis ton navigateur, puis, à la première mise à jour, depuis l'app elle-même. Il faut Android 8 ou plus récent.

L'app affiche le site complet de TikTok, adapté au téléphone : vidéo plein écran, commentaires dans un panneau, barre de navigation en bas, messages. Elle s'appuie sur la WebView d'Android et elle est écrite en Kotlin : le code Rust, le rendu amélioré, la génération d'images et les thèmes sont réservés à Windows. Elle n'envoie pas de notification quand elle est fermée.

## Fonctions sur Windows

- Meilleure version de chaque vidéo choisie d'office (1080p quand elle existe)
- Rendu haute précision par la carte graphique : netteté adaptative, dégradés sans bandes, couleurs inchangées
- 16 thèmes clairs ou sombres, couleurs au choix, police, et fond personnalisé : dégradé, lumière de la vidéo ou image
- Vidéo tournée d'un quart de tour (Ctrl + O) ou agrandie pour remplir l'écran (Ctrl + L)
- Nettoyage par IA des défauts de compression, en trois niveaux, avec un réseau pour l'anime et un pour les vidéos filmées ([entraînement](tools/train/README.md))
- Contraste local réglable et moins de fourmillements dans les zones calmes
- Agrandissement par IA des vidéos en basse qualité, au choix
- Génération d'images, de x2 à x8 ou jusqu'à la fréquence de l'écran, au choix
- Navigation rapide : un cran de molette change de vidéo, animations raccourcies
- Bannières dans l'app et notifications Windows pour les nouveaux messages
- Bandeau flouté sur les profils, fait avec la photo de profil
- Rechargement automatique après une coupure réseau ou un plantage de la page
- Mini-fenêtre toujours visible et mode épuré
- Vitesse de lecture gardée d'une vidéo à l'autre
- Pastille de messages non lus sur l'icône, rappel de pause, taille de l'affichage
- Mise à jour automatique, installée à la fermeture de l'app, avec une fenêtre qui présente les nouveautés

| Raccourci | Action |
|---|---|
| Ctrl + , | Paramètres (aussi avec la roue dentée en bas à gauche) |
| Ctrl + M | Messages |
| Ctrl + E | Commentaires |
| Ctrl + O | Tourner la vidéo |
| Ctrl + L | Remplir l'écran |
| Ctrl + H | Mode épuré |
| Ctrl + D | Mini-fenêtre |
| Ctrl + J | Comparer le rendu amélioré et le rendu normal |
| F11 | Plein écran |

La session et les réglages restent sur le PC, dans `%LOCALAPPDATA%\TikTokRust`. En plus de TikTok, l'app contacte seulement GitHub, pour chercher les mises à jour.

Le réseau d'agrandissement vient d'Anime4K (licence MIT) : voir [THIRD-PARTY.md](THIRD-PARTY.md).

## Compiler

Avec [Rust](https://rustup.rs) et [Inno Setup 6](https://jrsoftware.org/isinfo.php) :

```powershell
cargo test
powershell -ExecutionPolicy Bypass -File build.ps1
```

L'installateur arrive dans `dist\`.

Pour Android, avec un JDK 17 et le SDK Android 36, dans `android\` : `gradlew assembleRelease`. Le fichier `local.properties` y indique `sdk.dir` et, pour une version publiée, `signature` (un fichier avec `storeFile` et `password`). Une mise à jour doit être signée avec la même clé que la version installée.

## Publier une version

1. Changer `version` dans `Cargo.toml` et décrire les nouveautés en haut de `CHANGELOG.md` : `cargo test` échoue si elles manquent.
2. Compiler comme ci-dessus.
3. Créer une version GitHub avec le tag `vX.Y.Z`, y joindre `TikTokRust-Setup-X.Y.Z.exe` et reprendre le même texte.

Joindre aussi `TikTokRust-Android-X.Y.Z.apk`, même s'il n'a pas changé : l'app Android le cherche dans la dernière version. Sa version est dans `android/app/build.gradle.kts` et ses nouveautés dans `android/app/src/main/assets/nouveautes.md`.

Les apps installées la trouvent d'elles-mêmes. Elles vérifient l'empreinte SHA-256 donnée par GitHub avant de l'installer.
