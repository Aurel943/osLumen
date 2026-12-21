# Lumen OS

Environnement de bureau original (nom, logo, icônes et fonds d'écran propres, sans marque Microsoft), dont l'ergonomie s'inspire de Windows 11. Interface en français.

## État actuel
- Projet Vite + TypeScript (étape 1 faite). `index.html` ne contient que le balisage ; le code est dans `src/` :
  - `core/` : journal des erreurs (`journal.ts` : erreurs non rattrapées, promesses rejetées, notifications d'erreur ; clé « journal », affiché dans le Moniteur système), utilitaires DOM, stockage (`store.ts` : localStorage, ou fichier de config dans l'appli via `config.ts`), bus d'événements, glyphes, `env.ts` (`inTauri()`).
  - `system/` : infos système (`info.ts` : vraies mesures Rust dans l'appli, API du navigateur sinon ; `live.ts` les relève toutes les 2 s, 10 s en mode économiseur), contrôles du système (`controls.ts` : volume, Wi-Fi, Bluetooth, alimentation, ouverture avec l'appli du système ; null ou erreur dans un navigateur), applis installées (`launcher.ts`), fenêtre (`window.ts` : plein écran, mode shell, lancement avec la session), lien de téléchargement (`download.ts`).
  - `settings/` : réglages (`state.ts`) et leur application à l'interface (`apply.ts`).
  - `fs/` : interface `FileSystem` (`types.ts`, accès via `fs()` de `fs/index.ts`) avec deux implémentations : `browser.ts` (arbre JSON dans le localStorage, corbeille = dossier « Corbeille », origine des éléments dans la clé « trashinfo ») et `tauri.ts` (vrais fichiers du dossier personnel). `fs().bin` donne la corbeille consultable (liste, restauration, purge, vidage). Aussi l'arbre en mémoire (`tree.ts`), le résolveur de chemins (`path.ts`) et les récents.
  - `wm/` : gestionnaire de fenêtres (`wm.ts`), zones d'ancrage (`snap.ts` : moitiés, quarts, tiers, dispositions) et boîte de dialogue (`dialog.ts`).
  - `shell/` : bureau, barre des tâches, menu Démarrer, panneaux, paramètres rapides (`quick.ts` : vraies tuiles et vue Wi-Fi dans l'appli), notifications et sons (`sound.ts`, WebAudio), menu contextuel, session (`session.ts` : verrouillage, menu d'alimentation ; `pin.ts` : code de verrouillage haché, utilisé hors de la session Linux ; derrière l'écran de verrouillage, tout est `inert`), sélecteur de fenêtres (`switcher.ts`), restauration de la session (`restore.ts`, clé « session »), horloge.
  - `apps/<nom>/` : une appli par dossier, avec son CSS ; `apps/registry.ts` les déclare.
  - Les modules communiquent par `core/bus.ts` plutôt que par imports croisés.
- `src-tauri/` : appli de bureau Tauri 2. Accès disque limité au dossier personnel, fichiers cachés exclus (`capabilities/default.json`). Commandes Rust : `move_to_trash` (corbeille du système) et `trash_list` / `trash_restore` / `trash_purge` / `trash_empty` (éléments venus du dossier personnel, Linux et Windows ; `trash_can_list` renvoie false sous macOS), `lock_info` / `lock_engage` / `lock_unlock` (`lock_cmd.rs` : dans la session Linux, mot de passe du compte vérifié par PAM chargé à l'exécution, service `/etc/pam.d/lumen-os` livré dans le .deb ; pendant le verrouillage, autres fenêtres réduites, Lumen au-dessus et clavier/souris capturés par GTK ; seule une vérification réussie côté Rust lève le verrouillage ; verrou « delay » de logind pour verrouiller avant la veille ; pas de mot de passe en mode essai), `system_info` (sysinfo + starship-battery) et `kill_process` (même utilisateur seulement, jamais Lumen OS ni ses parents, nom vérifié), `pty_*` (vrai shell via portable-pty), `list_apps` / `launch_app` (applis installées : fichiers .desktop, /Applications, menu Démarrer ; l'interface ne passe que des numéros), `config_read` / `config_write` (`app_config_dir/config.json`), `ctl_cmd.rs` (`volume_get` / `volume_set` : wpctl, pactl ou amixer sous Linux, osascript sous macOS, Core Audio sous Windows ; `radios`, `wifi_*`, `bluetooth_set` : nmcli et bluetoothctl sous Linux, networksetup sous macOS, netsh sous Windows ; `power`, `session_info`, `open_path`). Chaque commande système a un délai maximal (`run_for`). `exe_cmd.rs` : programmes .exe / .msi (`exe_support`, `exe_run`, `exe_tool`) : lancés par le shell sous Windows, par Wine ailleurs (`wine start /unix`, `wine msiexec /i`) ; le lanceur lit aussi les raccourcis que Wine range dans `applications/wine/…`. Côté interface : `runProgram` dans `apps/openFile.ts` et la carte « Programmes .exe » de Paramètres. Plugins : fs, autostart (argument `--shell`), global-shortcut (Ctrl + Alt + Espace).
- Commandes : `npm run dev` (développement web), `npm test` (Vitest), `npm run e2e` (Playwright, scénarios de `e2e/` sur le site, lancés sur chaque PR et avant la publication du site), `npm run build` (types + build dans `dist/`), `npm run app:dev` / `npm run app:build` (appli de bureau, demande Rust), `cargo test` dans `src-tauri/`.
- Gestionnaire de fenêtres : déplacer, redimensionner, réduire, agrandir, ancrage (moitiés, quarts dans les coins, tiers et dispositions au survol du bouton Agrandir ou Ctrl + Alt + Z), Alt + Q (ou Alt + Tab) pour passer d'une fenêtre à l'autre, z-index et focus, fenêtres rouvertes au déverrouillage (Paramètres › Système).
- Barre des tâches centrée, menu Démarrer avec recherche, paramètres rapides, calendrier (événements du jour, un clic ouvre l'appli Calendrier), notifications, menus contextuels.
- Applis : Fichiers, Navigateur, Bloc-notes, Calculatrice, Dessin, Terminal, Boutique, Corbeille (restauration à l'emplacement d'origine), Moniteur système (fin de tâche des fenêtres, arrêt des processus de l'utilisateur dans l'appli), Capture d'écran, Calendrier (événements, rappels en notification), Horloge, Morpion, Paramètres, À propos, Lecteur, Lecteur PDF, Visionneuse.
- Raccourcis : Ctrl + Alt + touche (`shell/shortcuts.ts`, AltGr ignoré) et F11 ; Ctrl + Alt + Espace est global dans l'appli.
- Site web : tout tourne dans le navigateur (fichiers dans le localStorage, terminal aux commandes de Lumen, mesures limitées à ce que le navigateur donne). Appli de bureau : vrais fichiers, vrai shell, vraies mesures, applis installées.
- Session Linux complète (`linux/`) : `lumen-os-session` (Openbox + `lumen-os --shell`, variable `LUMEN_SESSION=1`), entrée de session X `lumen-os.desktop`, config Openbox `openbox-rc.xml` (le focus suit la souris : une capture des clics par Openbox bloquait la vue web), tous trois livrés dans le .deb. `install.sh` transforme une Debian/Ubuntu sans bureau en machine Lumen OS (LightDM, ouverture automatique, Wine 32 et 64 bits sur amd64 sauf `LUMEN_EXE=0`). Guide : `docs/installer-lumen-os.md`.
- Image ISO (`iso/`) : `iso/build.sh paquet.deb sortie/` fabrique `lumen-os_amd64.iso` avec live-build (Debian 13) : mode essai qui ouvre la session Lumen OS, installateur Calamares à la marque Lumen OS (`iso/config/includes.chroot_after_packages/etc/calamares/branding/lumen`, lancé par `/usr/bin/lumen-install`), écran de démarrage Plymouth `lumen`, menu GRUB de l'ISO, fond de l'écran de connexion. Images générées depuis les SVG de `iso/branding/`. En mode essai, `session_info` renvoie `live` et le bureau affiche « Installer Lumen OS » (`install_system`). Le lanceur respecte `TryExec`.
- Limites restantes : sur le site, volume, Wi-Fi, Bluetooth et alimentation restent simulés (un navigateur ne peut pas les piloter) ; Bluetooth et mode avion seulement sous Linux ; sous macOS, pas de liste des réseaux Wi-Fi ; sous Windows, le Wi-Fi ne se coupe pas (connexion et déconnexion seulement) ; la copie de dossiers n'existe pas dans le terminal du site ; sous macOS, la corbeille n'est pas consultable depuis Lumen (envoi seulement).

## Objectif : passer d'une façade à une vraie appli de bureau
Cible recommandée : une **appli de bureau Tauri 2** (Rust + webview), qui réutilise l'interface web et tourne en plein écran comme un « shell ».

### Étape 1 — Structurer le projet (faite)
- Initialiser Vite + TypeScript, découper `index.html` en modules : `wm/` (gestion des fenêtres), `shell/` (barre des tâches, menu, panneaux), `apps/<nom>/`, `fs/`, `settings/`.
- Garder exactement le même rendu visuel et les mêmes comportements.
- Ajouter des tests (Vitest) pour la calculatrice, le résolveur de chemins et le gestionnaire de fenêtres.

### Étape 2 — Brancher le vrai système (faite)
- **Fichiers** (fait) : remplacer le FS JSON par une interface `FileSystem` dont l'implémentation Tauri utilise `@tauri-apps/plugin-fs`, limitée au dossier personnel de l'utilisateur. L'implémentation localStorage reste disponible en mode navigateur.
- **Terminal** (fait ; le site garde un terminal enrichi : Tab, mv, cp, arbre, systeme…) : un vrai shell via un pseudo-terminal (crate `portable-pty` côté Rust) et `xterm.js` côté interface.
- **Bloc-notes, Visionneuse et Dessin** (fait, via `FileSystem`) : ouvrir et enregistrer de vrais fichiers (txt, md, png, jpg).
- **Lanceur** (fait, menu Démarrer › Toutes les applis et recherche) : lister et lancer les applications installées sur la machine.
- **Infos système** (fait : zone de notification et appli Moniteur système) : batterie, réseau, CPU et RAM réels via des commandes Rust ; le volume système si l'OS le permet (fait, ainsi que le Wi-Fi : paramètres rapides).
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
- `.github/workflows/app.yml` : tests Rust sur chaque PR ; image ISO construite dans un conteneur Debian 13 (job `iso`) après les installateurs, ajoutée à la version si elle réussit ; installateurs Windows, macOS et Linux (amd64, et .deb arm64) à chaque push sur `main`, publiés dans une version GitHub (`build-N`), avec des copies à nom fixe `lumen-os_amd64.deb`, `lumen-os_arm64.deb` et `install.sh` (utilisées par le script d'installation). Sur les PR, `cargo check` et `cargo test` tournent aussi sous Windows et macOS. Le site renvoie vers https://github.com/Aurel943/osLumen/releases/latest (À propos, Paramètres, Moniteur).
- Toute pull request ouverte est ensuite fusionnée sur `main` (demande du propriétaire du projet).
