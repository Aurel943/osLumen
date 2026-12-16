# Lumen OS

Environnement de bureau original (nom, logo, icônes et fonds d'écran propres, sans marque Microsoft), dont l'ergonomie s'inspire de Windows 11. Interface en français.

## État actuel
- Projet Vite + TypeScript (étape 1 faite). `index.html` ne contient que le balisage ; le code est dans `src/` :
  - `core/` : utilitaires DOM, stockage (`store.ts` : localStorage, ou fichier de config dans l'appli via `config.ts`), bus d'événements, glyphes, `env.ts` (`inTauri()`).
  - `system/` : infos système (`info.ts` : vraies mesures Rust dans l'appli, API du navigateur sinon ; `live.ts` les relève toutes les 2 s), applis installées (`launcher.ts`), fenêtre (`window.ts` : plein écran, mode shell, lancement avec la session), lien de téléchargement (`download.ts`).
  - `settings/` : réglages (`state.ts`) et leur application à l'interface (`apply.ts`).
  - `fs/` : interface `FileSystem` (`types.ts`, accès via `fs()` de `fs/index.ts`) avec deux implémentations : `browser.ts` (arbre JSON dans le localStorage, corbeille = dossier « Corbeille ») et `tauri.ts` (vrais fichiers du dossier personnel). Aussi l'arbre en mémoire (`tree.ts`), le résolveur de chemins (`path.ts`) et les récents.
  - `wm/` : gestionnaire de fenêtres (`wm.ts`) et boîte de dialogue (`dialog.ts`).
  - `shell/` : bureau, barre des tâches, menu Démarrer, panneaux, notifications, menu contextuel, session, horloge.
  - `apps/<nom>/` : une appli par dossier, avec son CSS ; `apps/registry.ts` les déclare.
  - Les modules communiquent par `core/bus.ts` plutôt que par imports croisés.
- `src-tauri/` : appli de bureau Tauri 2. Accès disque limité au dossier personnel, fichiers cachés exclus (`capabilities/default.json`). Commandes Rust : `move_to_trash` (corbeille du système), `system_info` (sysinfo + starship-battery), `pty_*` (vrai shell via portable-pty), `list_apps` / `launch_app` (applis installées : fichiers .desktop, /Applications, menu Démarrer ; l'interface ne passe que des numéros), `config_read` / `config_write` (`app_config_dir/config.json`). Plugins : fs, autostart (argument `--shell`), global-shortcut (Ctrl + Alt + Espace).
- Commandes : `npm run dev` (développement web), `npm test` (Vitest), `npm run build` (types + build dans `dist/`), `npm run app:dev` / `npm run app:build` (appli de bureau, demande Rust), `cargo test` dans `src-tauri/`.
- Gestionnaire de fenêtres : déplacer, redimensionner, réduire, agrandir, ancrage sur une moitié d'écran, z-index et focus.
- Barre des tâches centrée, menu Démarrer avec recherche, paramètres rapides, calendrier, notifications, menus contextuels.
- Applis : Fichiers, Bloc-notes, Calculatrice, Dessin, Terminal, Moniteur système, Horloge, Morpion, Paramètres, À propos, Visionneuse.
- Raccourcis : Ctrl + Alt + touche (`shell/shortcuts.ts`, AltGr ignoré) et F11 ; Ctrl + Alt + Espace est global dans l'appli.
- Site web : tout tourne dans le navigateur (fichiers dans le localStorage, terminal aux commandes de Lumen, mesures limitées à ce que le navigateur donne). Appli de bureau : vrais fichiers, vrai shell, vraies mesures, applis installées.
- Limites restantes : les tuiles Wi-Fi / Bluetooth / mode avion et le curseur de volume ne pilotent pas le système ; la copie de dossiers n'existe pas dans le terminal du site.

## Objectif : passer d'une façade à une vraie appli de bureau
Cible recommandée : une **appli de bureau Tauri 2** (Rust + webview), qui réutilise l'interface web et tourne en plein écran comme un « shell ».

### Étape 1 — Structurer le projet (faite)
- Initialiser Vite + TypeScript, découper `index.html` en modules : `wm/` (gestion des fenêtres), `shell/` (barre des tâches, menu, panneaux), `apps/<nom>/`, `fs/`, `settings/`.
- Garder exactement le même rendu visuel et les mêmes comportements.
- Ajouter des tests (Vitest) pour la calculatrice, le résolveur de chemins et le gestionnaire de fenêtres.

### Étape 2 — Brancher le vrai système (faite, sauf le volume)
- **Fichiers** (fait) : remplacer le FS JSON par une interface `FileSystem` dont l'implémentation Tauri utilise `@tauri-apps/plugin-fs`, limitée au dossier personnel de l'utilisateur. L'implémentation localStorage reste disponible en mode navigateur.
- **Terminal** (fait ; le site garde un terminal enrichi : Tab, mv, cp, arbre, systeme…) : un vrai shell via un pseudo-terminal (crate `portable-pty` côté Rust) et `xterm.js` côté interface.
- **Bloc-notes, Visionneuse et Dessin** (fait, via `FileSystem`) : ouvrir et enregistrer de vrais fichiers (txt, md, png, jpg).
- **Lanceur** (fait, menu Démarrer › Toutes les applis et recherche) : lister et lancer les applications installées sur la machine.
- **Infos système** (fait : zone de notification et appli Moniteur système) : batterie, réseau, CPU et RAM réels via des commandes Rust ; le volume système si l'OS le permet (pas fait).
- **Paramètres** (fait, repris du localStorage au premier lancement) : persistance dans un fichier de config (`app_config_dir`) au lieu du localStorage.

### Étape 3 — Mode shell (faite)
- Option plein écran sans bordure, lancement au démarrage de la session (Paramètres › Système).
- Raccourcis clavier globaux.

## Règles
- Ne jamais utiliser le nom, le logo, les icônes ni les fonds d'écran de Windows ou d'une autre marque.
- Les textes de l'interface restent en français.
- Les accès disque passent toujours par l'interface `FileSystem`. Toute suppression demande une confirmation et envoie à la corbeille quand c'est possible.
- Garder le mode navigateur fonctionnel (démo sans Tauri).

## Publication
- Le site de démo est construit et publié par GitHub Actions (`.github/workflows/pages.yml`) à chaque push sur `main` du dépôt `Aurel943/osLumen` : https://aurel943.github.io/osLumen/ (source Pages : « GitHub Actions »). Les PR lancent les tests et le build.
- `.github/workflows/app.yml` : tests Rust sur chaque PR ; installateurs Windows, macOS et Linux à chaque push sur `main`, publiés dans une version GitHub (`build-N`). Le site renvoie vers https://github.com/Aurel943/osLumen/releases/latest (À propos, Paramètres, Moniteur).
- Toute pull request ouverte est ensuite fusionnée sur `main` (demande du propriétaire du projet).
