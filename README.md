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

Les installateurs Windows, macOS et Linux sont aussi fabriqués automatiquement : onglet **Actions** du dépôt, workflow « Appli de bureau », section *Artifacts*.

Dans l'appli de bureau, Fichiers, Bloc-notes, Dessin et Terminal travaillent sur les vrais fichiers de votre dossier personnel (fichiers cachés exclus), et les suppressions passent par la corbeille du système. Sur le site, tout reste dans le navigateur.

Le code est en TypeScript dans `src/` (gestion des fenêtres, shell, applis, système de fichiers, réglages). `CLAUDE.md` décrit l'organisation, la feuille de route (vers une appli de bureau Tauri 2) et les règles du projet.
