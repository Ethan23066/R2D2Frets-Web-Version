# R2D2Frets Web Version

Portage navigateur de [R2D2Frets](https://github.com/Ethan23066/R2D2Frets), pensé pour être hébergé gratuitement sur GitHub Pages. Le jeu est exécuté dans le navigateur avec HTML, CSS, Canvas et Web Audio ; aucun serveur PHP n'est requis en production.

## Jouer

Charge un fichier audio local (MP3, WAV, OGG, M4A ou autre format décodable par le navigateur), puis démarre la partie. Le fichier reste sur l'appareil : il n'est pas envoyé au dépôt.

- Clavier : touches `1` à `5` ; `Entrée` ou `Espace` pour gratter en mode gratte
- Manette : boutons de façade pour les frettes, gâchettes ou croix directionnelle pour gratter
- Mobile : commandes tactiles
- Paramètres : décalage audio, mode gratte et palettes de couleurs
- Bouton « Essayer la démo » : morceau synthétisé localement, sans téléchargement

## Lancer en local avec PHP

PHP sert les fichiers statiques localement ; le jeu lui-même reste côté navigateur.

```bash
php -S 127.0.0.1:8080
```

Puis ouvre <http://127.0.0.1:8080>.

## Publication GitHub Pages

Le dépôt doit être autorisé à publier Pages via **Settings → Pages → Build and deployment → GitHub Actions**. Une fois cette source activée, chaque push sur `main` déclenche le workflow de déploiement. GitHub Pages ne peut pas exécuter de scripts PHP côté serveur.
