# Rust TikTok

TikTok pour Windows, dans une fenêtre légère écrite en Rust.

L'app affiche le site officiel tiktok.com avec WebView2, le moteur web déjà intégré à Windows. Likes, abonnements et messages sont donc ceux de ton compte, sans copie à synchroniser.

Projet personnel, sans lien avec TikTok ni ByteDance.

## Installer

Télécharge `RustTikTok-Setup-x.y.z.exe` dans la [dernière version](https://github.com/mathisadv-cpu/rust-tiktok/releases/latest) et lance-le. Pas besoin de droits administrateur.

Il faut Windows 10 (1809 ou plus récent) ou Windows 11, en 64 bits. L'installateur n'est pas signé : Windows peut afficher un avertissement au premier lancement.

## Fonctions

- Deux interfaces au choix : celle de TikTok, ou une nouvelle en bêta avec menu d'accueil, amis, lives, messages, listes du compte et barre flottante (Ctrl + B)
- Lives de la nouvelle interface : image sur toute la largeur, lumière d'ambiance, chat et cadeaux masquables, liste des lives au bord gauche
- Profil personnel dans la nouvelle interface : nom, phrase, couleurs, cadre animé, GIF ou vidéo en photo, bannière et fond, gardés sur le PC
- Meilleure version de chaque vidéo choisie d'office (1080p quand elle existe)
- Rendu haute précision par la carte graphique : netteté adaptative, dégradés sans bandes, couleurs inchangées
- 16 thèmes clairs ou sombres, couleurs au choix, police, et fond personnalisé : dégradé, lumière de la vidéo ou image
- Vidéo tournée d'un quart de tour (Ctrl + O) ou agrandie pour remplir l'écran (Ctrl + L)
- Ralenti et accéléré ×2, ×5 et ×10 depuis la vidéo, avec des images calculées en plus au ralenti
- Capture d'image en pleine qualité, enregistrée dans Images et copiée
- Historique local des vidéos regardées, avec recherche
- Filtres du fil : mots, hashtags, comptes, diaporamas photo et lives
- Plusieurs comptes, chacun avec sa session et son historique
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
| Ctrl + B | Menu d'accueil de la nouvelle interface |
| Ctrl + S | Capturer l'image |
| Ctrl + Y | Vidéos déjà vues |
| Ctrl + H | Mode épuré |
| Ctrl + D | Mini-fenêtre |
| Ctrl + J | Comparer le rendu amélioré et le rendu normal |
| F11 | Plein écran |

Les sessions, l'historique et les réglages restent sur le PC, dans `%LOCALAPPDATA%\TikTokRust`. En plus de TikTok, l'app contacte seulement GitHub, pour chercher les mises à jour.

Le réseau d'agrandissement vient d'Anime4K (licence MIT) : voir [THIRD-PARTY.md](THIRD-PARTY.md).

## Compiler

Avec [Rust](https://rustup.rs) et [Inno Setup 6](https://jrsoftware.org/isinfo.php) :

```powershell
cargo test
powershell -ExecutionPolicy Bypass -File build.ps1
```

L'installateur arrive dans `dist\`.

Le dossier `android\` contient l'ancienne version pour téléphone, arrêtée à la 1.8.0.

## Publier une version

1. Changer `version` dans `Cargo.toml` et décrire les nouveautés en haut de `CHANGELOG.md` : `cargo test` échoue si elles manquent.
2. Compiler comme ci-dessus.
3. Créer une version GitHub avec le tag `vX.Y.Z`, y joindre `RustTikTok-Setup-X.Y.Z.exe` et reprendre le même texte. Joindre aussi une copie nommée `TikTokRust-Setup-X.Y.Z.exe` : les versions jusqu'à la 1.9.0, quand l'app s'appelait TikTok Rust, ne cherchent que ce nom.

Les apps installées la trouvent d'elles-mêmes. Elles vérifient l'empreinte SHA-256 donnée par GitHub avant de l'installer.
