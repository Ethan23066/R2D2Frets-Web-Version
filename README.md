# R2D2Frets Web Version

Portage navigateur de [R2D2Frets](https://github.com/Ethan23066/R2D2Frets), pensé pour être hébergé sur GitHub Pages. Le jeu reprend l'identité visuelle de R2D2Frets — piste de guitare en perspective, cinq voies colorées, panneaux sombres et accents or/cyan — avec Canvas, HTML, CSS et Web Audio. Il ne dépend pas du moteur natif ni de son outillage C/C++ ou Python.

## Jouer

Charge un fichier audio local décodable par le navigateur, puis démarre la partie. Le fichier reste sur l'appareil : il n'est pas envoyé au dépôt.

- Clavier : touches `1` à `5` ; `Entrée` ou `Espace` pour gratter en mode gratte
- Manette : boutons de façade pour les frettes, gâchettes ou croix directionnelle pour gratter
- Mobile : commandes tactiles
- Paramètres : décalage audio, mode gratte et palettes de couleurs
- Bouton « Essayer la démo » : morceau synthétisé localement, sans téléchargement

## Publication GitHub Pages

Le dépôt doit être autorisé à publier Pages via **Settings → Pages → Build and deployment → GitHub Actions**. Une fois cette source activée, chaque push sur `main` déclenche le workflow de déploiement. Le rendu utilise le Canvas du navigateur ; aucun backend n'est nécessaire.
