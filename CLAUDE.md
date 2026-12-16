# Lumen OS

Environnement de bureau original (nom, logo, icônes et fonds d'écran propres, sans marque Microsoft), dont l'ergonomie s'inspire de Windows 11. Interface en français.

## État actuel
- `index.html` : prototype autonome, entièrement côté navigateur (HTML/CSS/JS vanilla, aucune dépendance).
- Gestionnaire de fenêtres : déplacer, redimensionner, réduire, agrandir, ancrage sur une moitié d'écran, z-index et focus.
- Barre des tâches centrée, menu Démarrer avec recherche, paramètres rapides, calendrier, notifications, menus contextuels.
- Applis : Fichiers, Bloc-notes, Calculatrice, Dessin, Terminal, Horloge, Morpion, Paramètres, À propos, Visionneuse.
- Limite principale : tout est simulé. Le système de fichiers est un objet JSON dans le localStorage, le terminal interprète des commandes inventées et le Wi-Fi ou le volume ne pilotent rien.

## Objectif : passer d'une façade à une vraie appli de bureau
Cible recommandée : une **appli de bureau Tauri 2** (Rust + webview), qui réutilise l'interface web et tourne en plein écran comme un « shell ».

### Étape 1 — Structurer le projet
- Initialiser Vite + TypeScript, découper `index.html` en modules : `wm/` (gestion des fenêtres), `shell/` (barre des tâches, menu, panneaux), `apps/<nom>/`, `fs/`, `settings/`.
- Garder exactement le même rendu visuel et les mêmes comportements.
- Ajouter des tests (Vitest) pour la calculatrice, le résolveur de chemins et le gestionnaire de fenêtres.

### Étape 2 — Brancher le vrai système
- **Fichiers** : remplacer le FS JSON par une interface `FileSystem` dont l'implémentation Tauri utilise `@tauri-apps/plugin-fs`, limitée au dossier personnel de l'utilisateur. L'implémentation localStorage reste disponible en mode navigateur.
- **Terminal** : un vrai shell via un pseudo-terminal (crate `portable-pty` côté Rust) et `xterm.js` côté interface.
- **Bloc-notes, Visionneuse et Dessin** : ouvrir et enregistrer de vrais fichiers (txt, md, png, jpg).
- **Lanceur** : lister et lancer les applications installées sur la machine.
- **Infos système** : batterie, réseau, CPU et RAM réels via des commandes Rust ; le volume système si l'OS le permet.
- **Paramètres** : persistance dans un fichier de config (`app_config_dir`) au lieu du localStorage.

### Étape 3 — Mode shell
- Option plein écran sans bordure, lancement au démarrage de la session.
- Raccourcis clavier globaux.

## Règles
- Ne jamais utiliser le nom, le logo, les icônes ni les fonds d'écran de Windows ou d'une autre marque.
- Les textes de l'interface restent en français.
- Les accès disque passent toujours par l'interface `FileSystem`. Toute suppression demande une confirmation et envoie à la corbeille quand c'est possible.
- Garder le mode navigateur fonctionnel (démo sans Tauri).

## Publication
- Le site de démo est servi par GitHub Pages depuis la branche `main` du dépôt `Aurel943/osLumen` : https://aurel943.github.io/osLumen/
- Toute pull request ouverte est ensuite fusionnée sur `main` (demande du propriétaire du projet).
