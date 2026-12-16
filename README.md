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

Le code est en TypeScript dans `src/` (gestion des fenêtres, shell, applis, système de fichiers, réglages). `CLAUDE.md` décrit l'organisation, la feuille de route (vers une appli de bureau Tauri 2) et les règles du projet.
