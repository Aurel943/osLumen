# Lumen OS

Environnement de bureau original dans le navigateur (gestionnaire de fenêtres, barre des tâches, menu Démarrer, applis intégrées). Interface en français.

**Essayer en ligne : https://aurel943.github.io/osLumen/**

## Développer

```bash
npm install
npm run dev      # serveur de développement
npm test         # tests (Vitest)
npm run build    # vérification des types et build dans dist/
```

### Appli de bureau (Tauri)

Avec [Rust](https://rustup.rs) installé (et, sous Linux, les paquets WebKitGTK indiqués par la [documentation Tauri](https://v2.tauri.app/start/prerequisites/)) :

```bash
npm run app:dev     # lance l'appli de bureau en développement
npm run app:build   # fabrique l'installateur
```

**Télécharger l'appli** : https://github.com/Aurel943/osLumen/releases/latest (Windows `.msi`/`.exe`, macOS `.dmg`, Linux `.AppImage`/`.deb`). Les installateurs sont refaits et publiés automatiquement à chaque mise à jour de `main`. Ils ne sont pas signés : Windows demande « Informations complémentaires → Exécuter quand même », macOS un clic droit → « Ouvrir » la première fois.

Dans l'appli : vrais fichiers du dossier personnel, vrai shell dans le Terminal, Moniteur système avec les vraies mesures, applis de l'ordinateur dans le menu Démarrer (« Toutes les applis »), réglages enregistrés dans un fichier, mode shell plein écran et lancement avec la session (Paramètres › Système). Ctrl + Alt + Espace ramène Lumen OS depuis n'importe quelle appli.

Dans l'appli de bureau, Fichiers, Bloc-notes, Dessin et Terminal travaillent sur les vrais fichiers de votre dossier personnel (fichiers cachés exclus), et les suppressions passent par la corbeille du système. Sur le site, tout reste dans le navigateur.

Le code est en TypeScript dans `src/` (gestion des fenêtres, shell, applis, système de fichiers, réglages). `CLAUDE.md` décrit l'organisation, la feuille de route (vers une appli de bureau Tauri 2) et les règles du projet.
