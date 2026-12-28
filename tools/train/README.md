# Entraînement du nettoyage par IA

Ces scripts produisent les réseaux de `src/models/`, lus par `src/scripts/clean.js`. Ils ne servent pas à compiler l'app.

1. Mettre des vidéos 1080p de bonne qualité dans `src/` : `r_*.mkv` pour les vidéos filmées, `a_*.mkv` pour l'animation.
2. `python prep.py 5` fabrique les paires (extrait compressé comme sur TikTok, original).
3. `python pack.py` les regroupe en fichiers lus depuis le disque.
4. `python train.py real 32 16 17 real-ultra` : domaine, largeur, couches, minutes, nom.
   Un septième argument donne un modèle de départ. Tailles utilisées : `fast` 16 × 6, `quality` 32 × 8, `ultra` 32 × 16.
5. `python export.py m_real-ultra.pt` écrit le fichier `.b64` à copier dans `src/models/`.

Il faut Python, PyTorch avec une carte graphique, OpenCV et ffmpeg.
Les extraits dont le nom est dans `VAL` (`prep.py`) ne servent jamais à l'entraînement, seulement à mesurer le résultat.
