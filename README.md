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

### Le système (Tauri, Linux)

Lumen OS installé démarre directement sur ce bureau : pas d'autre bureau Linux derrière. L'interface est la même que celle du site, affichée par un programme Rust (Tauri) qui parle au vrai système. Avec [Rust](https://rustup.rs) installé et les paquets WebKitGTK indiqués par la [documentation Tauri](https://v2.tauri.app/start/prerequisites/) :

```bash
npm run app:dev     # lance l'interface branchée sur le système, dans une fenêtre, pour développer
npm run app:build -- --bundles deb   # fabrique le paquet .deb
```

**Télécharger Lumen OS** : https://github.com/Aurel943/osLumen/releases/latest (images ISO pour PC, machine virtuelle et Mac à puce Apple, ou `install.sh` pour une Debian ou Ubuntu existante ; voir `docs/installer-lumen-os.md`). Tout est refait et publié à chaque mise à jour de `main`. Il n'y a plus de version Windows, macOS ou AppImage.

Dans Lumen OS installé : vrais fichiers du dossier personnel, vrai shell dans le Terminal, Moniteur système avec les vraies mesures, applis de l'ordinateur dans le menu Démarrer (« Toutes les applis »), réglages enregistrés dans un fichier, mode shell plein écran et lancement avec la session (Paramètres › Système). Ctrl + Alt + Espace ramène Lumen OS depuis n'importe quelle appli.

Volume et Wi-Fi sont réels dans Lumen OS installé : le curseur de volume et le bouton muet pilotent le son du système (PipeWire, PulseAudio ou ALSA) ; la vue Wi-Fi des paramètres rapides liste les réseaux, s'y connecte avec mot de passe et coupe le Wi-Fi (NetworkManager). Sur le site, ces réglages restent simulés car un navigateur ne peut pas les piloter.

**Programmes .exe** : dans Lumen OS installé, un double-clic sur un `.exe` ou un `.msi` dans Fichiers l'installe ou le lance grâce à la couche de compatibilité Wine, déjà présente sur PC ; les programmes installés apparaissent dans le menu Démarrer. La plupart des logiciels courants marchent, pas tous. Sur un processeur ARM (UTM sur Mac à puce Apple), Lumen propose d'ajouter un traducteur au premier double-clic : les applis courantes marchent, plus lentement. Sur le site, ils ne peuvent pas s'exécuter.

**Applis .deb et .AppImage** : dans la session Lumen OS, un double-clic dans Fichiers les installe après confirmation et analyse de l'antivirus (mot de passe demandé pour un `.deb`), puis elles apparaissent dans le menu Démarrer et se désinstallent d'un clic droit. Prenez le fichier fait pour votre processeur : `amd64` ou `x86_64` sur un PC, `arm64` ou `aarch64` dans une machine virtuelle sur Mac à puce Apple.

**Boutique et mises à jour** : dans Lumen OS installé sur Linux, la Boutique installe en un clic les applis de Flathub (Flatpak, pour l'utilisateur, sans mot de passe), et Paramètres → Mises à jour installe les mises à jour du système et la dernière version de Lumen OS (empreinte et signature vérifiées). Sur le site, la Boutique est une démo.

**Administration** (Paramètres → Administration, dans Lumen OS installé) : comptes de l'ordinateur (ajouter, supprimer, mot de passe, droits d'administrateur ; le dernier administrateur ne peut pas être retiré), ouverture automatique d'une session, nom de l'ordinateur, pare-feu et ports ouverts, services en panne ou en marche, place utilisée et nettoyage, erreurs du système. Le mot de passe est demandé à chaque action. Sur le site, c'est une démo sur un ordinateur imaginaire.

**Navigateur** : dans Lumen OS installé, un vrai navigateur à onglets (glisser pour les réordonner, clic du milieu pour fermer, Ctrl+Maj+T pour rouvrir). Page Nouvel onglet avec recherche et sites fréquents, barre d'adresse avec complétion, favoris et barre des favoris, historique par jour, liste des téléchargements (Ouvrir, Afficher), zoom, recherche dans la page, impression, et raccourcis habituels (Ctrl+T, Ctrl+W, Ctrl+L, Ctrl+F, Ctrl+D, Ctrl+H, Ctrl+J, Ctrl+Tab). Il bloque aussi les publicités et les traqueurs (bouclier pour le désactiver sur un site), propose des suggestions de recherche, d'onglets, de favoris et d'historique pendant la saisie, et offre la navigation privée (Ctrl+Maj+N), un mode lecture (F9), la traduction de la page en français, les onglets épinglés, l'icône de son avec coupure par onglet, un zoom mémorisé par site et la restauration de la session précédente. Le moteur se choisit dans Paramètres ou dans les Réglages du navigateur ; les données restent sur l'ordinateur.

**Mots de passe et sites dangereux** : le Navigateur de Lumen OS installé propose d'enregistrer les mots de passe et les remplit. Ils sont dans un coffre chiffré (AES-256-GCM, clé tirée du mot de passe du compte par Argon2id), ouvert au déverrouillage de l'écran et fermé au verrouillage ; l'appli « Mots de passe » les gère. Les sites d'hameçonnage et les sites piégés connus sont bloqués, avec des listes publiques téléchargées chaque jour et consultées sur l'ordinateur.

**Réseau et scanner** (dans Lumen OS installé) : partages réseau (NAS, autres ordinateurs) ouverts dans Fichiers, VPN WireGuard et OpenVPN (Paramètres → Réseau), appli Numérisation (PDF de plusieurs pages ou images).

**Retour en arrière** : Lumen OS installé depuis l'image ISO copie le système avant chaque mise à jour (Btrfs). Une mise à jour ratée s'annule depuis Paramètres → Mises à jour, ou depuis le menu de démarrage si l'ordinateur ne s'ouvre plus. Les fichiers personnels ne reculent jamais.

**Outils de développement du Navigateur** : F12 ouvre un panneau en français, ancrable en bas ou à droite, avec sept onglets : Console (messages, erreurs, exécution de JavaScript avec historique et `$0`), Éléments (arbre du DOM, sélection à la souris avec Ctrl+Maj+C, modèle de boîte, règles CSS appliquées et styles calculés modifiables, attributs, accessibilité), Réseau (requêtes, tailles, cascade et étapes de chaque requête), Performances (TTFB, FCP, LCP, CLS, étapes du chargement, composition de la page, images par seconde en direct), Stockage (cookies, stockage local et de session modifiables, IndexedDB, caches, service workers), Audit (référencement, accessibilité dont les contrastes, bonnes pratiques, couleurs et polices de la page) et Code source (coloré, recherche, code d'origine ou DOM actuel, mise en forme du JSON, du CSS et du JavaScript minifié). S'y ajoutent les contours des éléments, l'édition du texte de la page, la désactivation du CSS, le mode appareil (Ctrl+Maj+M : tailles de téléphone, de tablette ou personnalisées, rotation) et l'Inspecteur web complet du moteur (Ctrl+Maj+I : débogueur, points d'arrêt, chronologies). Le « Mode développeur » des Réglages du navigateur ajoute le bouton </> à la barre et capture la console dès le chargement des pages. Le menu Démarrer propose aussi « Rechercher sur le web ». Google Chrome, Firefox, Chromium et Brave s'installent depuis la Boutique (Lumen OS sur Linux) ; sur Windows et macOS, la Boutique ouvre leur site officiel, ou le navigateur s'il est déjà installé. Sur le site, le Navigateur ouvre les pages dans un nouvel onglet.

**Tester mon ordinateur** : Wi-Fi, Bluetooth, son, micro, caméra, carte graphique, batterie et veille vérifiés en quelques minutes, même depuis la clé USB sans rien installer, avec un rapport à envoyer (QR code, copie ou fichier).

**Applis de base et matériel** : Lecteur (musique et vidéo), Lecteur PDF (recherche d'un mot, texte à sélectionner et à copier), Capture d’écran (touche Impr. écran) et enregistrement vidéo avec le son (Ctrl + Alt + R), archives `.zip` dans Fichiers. Dans Lumen OS installé sur Linux, Paramètres règle aussi les écrans (résolution, deuxième écran), le Bluetooth, les imprimantes et la vraie luminosité ; l'écran se verrouille à la mise en veille. S'y ajoutent le pavé tactile et la souris, les applis par défaut, les modes d'alimentation, la mémoire compressée, l'état de santé des disques, les micrologiciels et une taille d'affichage adaptée aux écrans très fins.

**Recherche** : le menu Démarrer trouve les applis, les fichiers et les mots écrits dans vos textes, PDF et documents de bureau, avec l'extrait trouvé. Tout reste sur l'ordinateur.

**Personnalisation** : n’importe quelle couleur d’accentuation, raccourcis clavier modifiables, horaires de « Ne pas déranger ».

**Fenêtres et organisation** : glisser une fenêtre dans un coin l'ancre sur un quart d'écran ; survoler le bouton Agrandir (ou Ctrl + Alt + Z) propose des dispositions en moitiés, en tiers ou en quarts ; Ctrl + Alt + flèches enchaînent les zones au clavier. Quand trop d'applis sont ouvertes pour la barre des tâches, le bouton « … » liste celles qui n'ont pas trouvé de place ; celle qu'on utilise reste toujours visible. Alt + Q (ou Alt + Tab quand le système le laisse passer) fait défiler les fenêtres ouvertes. Dans Lumen OS installé, les fenêtres des autres applis suivent les mêmes règles : ancrage, bureaux virtuels, raccourcis, thème et couleur ; et si le bureau s'arrête brutalement, il se relance sans les fermer. Au déverrouillage, les fenêtres de la dernière session reviennent à leur place (Paramètres → Système). L'appli Calendrier garde des événements avec rappel en notification, visibles aussi dans le calendrier de la barre des tâches. L'appli Corbeille restaure les éléments supprimés à leur emplacement d'origine ou les supprime définitivement, après confirmation (dans l'appli de bureau : corbeille du système sous Linux et Windows ; sous macOS, elle s'ouvre depuis le Finder). Dans l'appli de bureau, le Moniteur système peut arrêter un programme de l'utilisateur, après confirmation (jamais ceux du système ni Lumen OS lui-même).

**Sécurité** (appli « Sécurité », dans Lumen OS installé) : antivirus (moteur libre ClamAV, signatures mises à jour toutes seules) qui analyse les téléchargements, les clés USB et les programmes .exe avant leur lancement ; analyses rapide et complète, quarantaine avec restauration ; état des protections de l'ordinateur (pare-feu, correctifs automatiques, pages web isolées, AppArmor, démarrage sécurisé, chiffrement du disque). Aucun antivirus ne détecte tout, et ClamAV reconnaît surtout les menaces déjà connues. Sur le site, c'est une démo.

**Verrouillage et sauvegarde** : pare-feu actif, démarrage sécurisé (Secure Boot) pris en charge par l'ISO, verrouillage automatique avec un code, sauvegarde des dossiers et des réglages en un clic, chiffrée par un mot de passe si vous le voulez (Paramètres → Sauvegarde). À chaque version, chaque ISO est installée dans une machine virtuelle et le système installé est essayé (mot de passe, antivirus, administration, mise à jour, retour en arrière).

**Installer Lumen OS comme système** (machine virtuelle ou PC, démarrage direct sur le bureau Lumen OS) : voir [docs/installer-lumen-os.md](docs/installer-lumen-os.md). Le plus simple : démarrer sur l'image **`lumen-os_amd64.iso`** (Intel, AMD) ou **`lumen-os_arm64.iso`** (Mac à puce Apple, avec UTM) des [versions publiées](https://github.com/Aurel943/osLumen/releases/latest), essayer Lumen OS puis double-cliquer sur « Installer Lumen OS » (installateur graphique en français). L'ISO est fabriquée par `iso/build.sh` (live-build). Autre possibilité, sur une Debian ou une Ubuntu sans bureau :

```bash
curl -fsSL https://github.com/Aurel943/osLumen/releases/latest/download/install.sh | sudo bash
```

Dans l'appli de bureau, Fichiers, Bloc-notes, Dessin et Terminal travaillent sur les vrais fichiers de votre dossier personnel (fichiers cachés exclus), et les suppressions passent par la corbeille du système. Une longue copie montre son avancement et peut être annulée ; si un nom est déjà pris, Fichiers propose de remplacer, de garder les deux ou d'ignorer. Vos dossiers s'épinglent dans la colonne de gauche. « Dossiers système », en bas de cette colonne, montre `/etc`, `/usr`, `/var/log` et les réglages de vos applis, fichiers cachés compris, en lecture seule. Sur le site, tout reste dans le navigateur.

**Caractères spéciaux** : accents, €, œ et emojis sont gérés partout. Le Bloc-notes lit les fichiers UTF-8, UTF-16 et les anciens fichiers Windows (Windows-1252) sans « Ã© » ; les noms de fichiers acceptent les accents mais refusent, avec un message clair, les caractères interdits sur un des systèmes (`/ \ : * ? " < > |`) ; les recherches ignorent les accents (« ete » trouve « Été ») ; le Terminal démarre en UTF-8, même lancé depuis le Finder ; le navigateur affiche les adresses avec leurs accents et lit en UTF-8 les pages qui ne précisent pas leur encodage.

Le code est en TypeScript dans `src/` (gestion des fenêtres, shell, applis, système de fichiers, réglages). `CLAUDE.md` décrit l'organisation, la feuille de route (vers une appli de bureau Tauri 2) et les règles du projet.
