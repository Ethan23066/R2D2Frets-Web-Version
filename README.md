# R2D2Frets Web Version

Portage navigateur de [R2D2Frets](https://github.com/Ethan23066/R2D2Frets).

Cette version utilise HTML, CSS, Canvas, Web Audio et l'API Gamepad. Une musique chargée depuis l'appareil est décodée puis analysée pour produire automatiquement une partition jouable.

## Fonctionnalités

- Chargement local de fichiers MP3, WAV, OGG, M4A et FLAC pris en charge par le navigateur
- Génération automatique de notes sans serveur ni IA externe
- Contrôle clavier avec les touches `1` à `5`
- Support des manettes USB via la Web Gamepad API
- Mode gratte, décalage audio et palettes de couleurs
- Hébergement statique via GitHub Pages

## Développement local

```bash
python3 -m http.server 8080
```

Puis ouvrir `http://localhost:8080`.

## Publication

À chaque push sur `main`, le workflow GitHub Actions publie automatiquement le contenu à l'URL GitHub Pages du dépôt.
