# Installer Lumen OS

Deux façons d'installer Lumen OS :

- **L'image ISO (la plus simple)** : on démarre une machine virtuelle ou un PC sur l'image, on essaie Lumen OS, puis on l'installe avec son installateur graphique en français. `lumen-os_amd64.iso` pour un processeur Intel ou AMD, `lumen-os_arm64.iso` pour une machine virtuelle sur un Mac à puce Apple.
- **Le script** : sur une Debian ou une Ubuntu déjà installée sans bureau, une commande installe Lumen OS.

## Méthode 1 : l'image ISO

Une image ISO ne crée pas de machine virtuelle toute seule : c'est un disque d'installation, à mettre dans une machine créée avec un logiciel de virtualisation (ou à copier sur une clé USB pour un vrai PC).

### Sur un Mac à puce Apple (M1, M2, M3…), avec UTM

1. Téléchargez **`lumen-os_arm64.iso`** sur <https://github.com/Aurel943/osLumen/releases/latest>, et l'appli gratuite [UTM](https://mac.getutm.app/) (bouton « Download » ; la version de l'App Store est la même, payante).
2. Dans UTM : « Créer une nouvelle machine virtuelle » → **Virtualiser** → **Linux**.
3. À « Image ISO de démarrage », choisissez `lumen-os_arm64.iso`. Ne cochez rien d'autre.
4. Mémoire : **4096 Mo** (8192 si le Mac en a 16 Go). Processeurs : **4**. Disque : **30 Go**. Passez l'étape du dossier partagé, donnez un nom (« Lumen OS »), puis « Enregistrer ».
5. Lancez la machine avec ▶. Lumen OS s'ouvre en mode essai : double-cliquez sur **« Installer Lumen OS »** et choisissez « Effacer le disque » (celui de la machine virtuelle, pas celui du Mac).
6. À la fin, éteignez la machine, retirez l'image (dans UTM, sur la page de la machine : menu du lecteur CD/DVD → « Effacer »), puis relancez-la : elle démarre sur votre Lumen OS.

N'utilisez pas l'image `amd64` sur ces Mac : le processeur Intel y serait imité, et tout serait très lent. Les programmes .exe marchent aussi sur ARM, une fois leur prise en charge ajoutée (voir « Programmes .exe » plus bas).

### Sur un PC (ou un Mac Intel)

1. Téléchargez **`lumen-os_amd64.iso`** sur <https://github.com/Aurel943/osLumen/releases/latest> (environ 1,6 Go).
2. Créez une machine virtuelle (VirtualBox : type « Linux », version « Debian (64-bit) ») avec **2 processeurs, 4 Go de mémoire et 25 Go de disque**, et mettez l'ISO dans son lecteur optique. Hyper-V : dans les réglages de sécurité de la VM, choisissez le modèle « Microsoft UEFI Certificate Authority », ou désactivez le démarrage sécurisé.
3. Démarrez la machine. Le menu « Essayer ou installer Lumen OS » se lance tout seul après 5 secondes, puis le logo Lumen OS s'affiche et le bureau s'ouvre en **mode essai** : rien n'est écrit sur le disque.
4. Double-cliquez sur **« Installer Lumen OS »** sur le bureau. L'installateur demande, en français : la langue, le fuseau horaire, le clavier, le disque (« Effacer le disque » dans une machine virtuelle), puis votre nom et votre mot de passe. Laissez cochée la case « Démarrer la session sans demander de mot de passe » : Lumen OS demande quand même le mot de passe, sur son propre écran de verrouillage. Décochée, il serait demandé deux fois.
5. Cliquez sur « Installer » (environ 10 minutes), puis sur « Redémarrer maintenant », et retirez l'ISO du lecteur. La machine démarre ensuite directement sur Lumen OS.
6. Au premier démarrage, un assistant règle en une minute Internet, l'apparence, la sécurité et la sauvegarde (à revoir quand on veut : Paramètres → Système → « Revoir l'accueil »).

**Sur un vrai PC** : copiez l'ISO sur une clé USB (avec balenaEtcher, ou Rufus en mode « image DD »), démarrez le PC sur la clé (touche F12, F11 ou Échap au démarrage selon la marque), essayez Lumen OS, puis installez-le. Attention : « Effacer le disque » supprime tout ce qu'il contient ; pour garder le système déjà présent, choisissez « Installer à côté ».

**Démarrage sécurisé (Secure Boot)** : inutile de le couper dans le BIOS. L'ISO et le système installé démarrent avec un chargeur signé, reconnu par les PC du commerce.

L'ISO contient déjà tout : programmes .exe (voir plus bas), Firefox, outils pour les machines virtuelles, et les pilotes et micrologiciels des puces Wi-Fi, Bluetooth, graphiques et son courantes (Intel, AMD, NVIDIA par le pilote libre, Realtek, MediaTek, Qualcomm Atheros, Broadcom). Le Wi-Fi marche ainsi sans rien télécharger sur la plupart des PC. Exceptions connues : certaines vieilles puces Broadcom, et du matériel sorti très récemment.

**Écran noir ou brouillé au démarrage** : sur la clé, choisissez « Lumen OS - affichage de secours ». Une fois installé, appuyez sur Échap au démarrage et choisissez « Lumen OS (affichage de secours) ». L'affichage est plus lent, mais il ne dépend d'aucun pilote de carte graphique.

## Méthode 2 : le script, sur une Debian ou Ubuntu

Lumen OS s'installe par-dessus un Linux minimal (Debian ou Ubuntu, sans bureau). Un script installe le serveur graphique, le son, le réseau et Lumen OS. À chaque démarrage, la machine ouvre ensuite directement le bureau Lumen OS, en plein écran.

Il faut compter une vingtaine de minutes, surtout pour installer Debian.

### 1. Ce qu'il vous faut

| Votre ordinateur | Logiciel de virtualisation (gratuit) | Image Debian à télécharger |
| --- | --- | --- |
| Windows ou Linux (processeur Intel/AMD) | [VirtualBox](https://www.virtualbox.org/wiki/Downloads) | `debian-13.x.x-amd64-netinst.iso` |
| Mac avec puce Apple (M1, M2, M3… ; plus simple avec l'image ISO, voir la méthode 1) | [UTM](https://mac.getutm.app/) | `debian-13.x.x-arm64-netinst.iso` |
| Mac Intel | VirtualBox ou UTM | `debian-13.x.x-amd64-netinst.iso` |
| Linux | GNOME Boxes ou virt-manager (QEMU/KVM) | `debian-13.x.x-amd64-netinst.iso` |
| Windows Pro | Hyper-V (déjà inclus) ou VirtualBox | `debian-13.x.x-amd64-netinst.iso` |

L'image Debian se télécharge sur <https://www.debian.org/distrib/netinst> (« petit CD », environ 700 Mo). Prenez **amd64** pour un PC ou un Mac Intel, **arm64** pour un Mac à puce Apple.

Debian 12, Ubuntu Server 22.04 et Ubuntu Server 24.04 marchent aussi.

### 2. Créer la machine virtuelle

Réglages conseillés : **2 processeurs**, **4 Go de mémoire** (2 Go au minimum), **20 Go de disque**, réseau par défaut (NAT).

- **VirtualBox** : Nouvelle → choisissez l'image ISO → cochez « Skip Unattended Installation » (« Ignorer l'installation automatique ») → réglez mémoire, processeurs et disque. Dans Configuration → Affichage, mettez la mémoire vidéo à 128 Mo et le contrôleur graphique **VMSVGA**.
- **UTM (Mac)** : « Créer une nouvelle machine virtuelle » → Virtualiser → Linux → choisissez l'image ISO arm64. Laissez « Display » sur l'affichage par défaut (virtio-gpu).
- **GNOME Boxes** : « + » → choisissez le fichier ISO → personnalisez la mémoire si besoin.
- **Hyper-V** : Création rapide → source locale (l'ISO). Dans les paramètres de la machine, **désactivez le démarrage sécurisé** (ou choisissez le modèle « Autorité de certification UEFI Microsoft »), sinon Debian ne démarre pas.

### 3. Installer Debian (sans bureau)

Démarrez la machine et choisissez **Install** (l'installation en mode texte suffit). Répondez aux questions :

1. Langue **Français**, pays **France**, clavier **Français**.
2. Nom de la machine : par exemple `lumen`. Domaine : laissez vide.
3. **Mot de passe du superutilisateur (root) : laissez-le VIDE** et validez deux fois. Votre compte aura ainsi le droit d'utiliser `sudo`.
4. Créez votre compte (nom et mot de passe) : c'est lui qui ouvrira la session Lumen OS.
5. Partitionnement : « Assisté - utiliser un disque entier », puis validez les choix proposés et « Oui » pour écrire sur le disque.
6. **Sélection des logiciels** : **décochez** « Environnement de bureau Debian » et « GNOME ». Gardez seulement **« utilitaires usuels du système »** (cochez aussi « serveur SSH » si vous voulez vous connecter à distance).
7. Installez le programme de démarrage GRUB sur le disque principal (`/dev/sda` ou `/dev/vda`).
8. À la fin, retirez l'ISO si le logiciel ne le fait pas tout seul, puis redémarrez.

La machine démarre sur un écran noir en mode texte : connectez-vous avec votre compte.

### 4. Installer Lumen OS

Tapez ces deux commandes (la première installe `curl`, souvent absent d'une Debian minimale) :

```bash
sudo apt update && sudo apt install -y curl
```

```bash
curl -fsSL https://github.com/Aurel943/osLumen/releases/latest/download/install.sh | sudo bash
```

Le script installe tout ce qu'il faut (environ 5 minutes selon la connexion), puis affiche « Lumen OS est installé ». Redémarrez :

```bash
sudo reboot
```

Au redémarrage, la session Lumen OS s'ouvre toute seule sur l'écran de verrouillage : cliquez ou appuyez sur une touche, puis tapez le mot de passe de votre compte. Même avec l'ouverture automatique, l'ordinateur reste ainsi protégé.

#### Options du script

À placer avant `bash`, par exemple `curl … | sudo LUMEN_AUTOLOGIN=0 bash` :

- `LUMEN_AUTOLOGIN=0` : garder l'écran de connexion au lieu d'ouvrir la session automatiquement (on y choisit la session « Lumen OS »).
- `LUMEN_USER=nom` : compte qui ouvrira la session, si ce n'est pas le vôtre.
- `LUMEN_DEB=/chemin/lumen-os.deb` : installer un paquet déjà téléchargé.

## Ce qui marche

- **Volume** : le curseur des paramètres rapides et le bouton muet pilotent le vrai son de la machine (PipeWire). Les touches de volume du clavier marchent aussi, avec un indicateur à l'écran. Paramètres → Son règle le volume de chaque appli et la force des sons de Lumen OS.
- **Réseau** : la VM passe par un câble virtuel. L'icône réseau indique la connexion, mais la liste Wi-Fi reste vide : c'est normal, une VM n'a pas de carte Wi-Fi. Sur un vrai PC installé de la même façon, la liste des réseaux et la connexion avec mot de passe marchent (NetworkManager), y compris pour un réseau masqué. Paramètres → Réseau montre l'adresse IP et permet d'oublier un réseau enregistré.
- **Fichiers** : ce sont les vrais fichiers de votre dossier personnel dans la VM. Les suppressions vont à la corbeille. Clic droit → « Propriétés » : taille, dates, emplacement.
- **Dossiers système** : dans Fichiers, en bas de la colonne de gauche. Vous y parcourez `/etc`, `/usr`, `/var/log` et les réglages de vos applis (`.config`), fichiers cachés compris. Tout y est en lecture seule : un double-clic ouvre un texte ou une image, « Copier » en garde une copie dans vos dossiers, et « Copier le chemin » sert dans le Terminal. Un dossier réservé à l'administrateur reste fermé. Pour modifier un réglage : `sudo nano /etc/fstab` dans le Terminal, après en avoir gardé une copie.
- **Terminal** : un vrai shell Linux.
- **Applis** : le menu Démarrer liste les applis installées (par exemple Firefox) et les lance dans leur propre fenêtre. Ces fenêtres apparaissent dans la barre des tâches, après un petit trait : un clic les ramène devant ou les réduit, un clic droit les ferme. Agrandies, elles laissent la barre des tâches visible. Elles s'ancrent aux bords comme celles de Lumen OS (en les glissant, ou avec **Ctrl + Alt + flèches**), suivent les bureaux virtuels, et prennent le thème, la couleur et la taille d'affichage choisis dans Paramètres. Les applis de la Boutique reprennent surtout le thème clair ou sombre.
- **Menu Démarrer à votre goût** : clic droit sur une appli, de Lumen ou de l'ordinateur, puis « Épingler au menu Démarrer » ou « Retirer du menu Démarrer ». Glissez une appli pour la ranger (au clavier : Ctrl + flèches). Un clic droit dans le vide propose « Seulement l'essentiel » et « Applis d'origine ». Tout s'annule avec Ctrl + Alt + U.
- **Notifications** : celles des autres applis (téléchargement terminé dans Firefox, message reçu…) s'affichent comme celles de Lumen OS et restent dans le centre de notifications. Un clic droit sur l'une d'elles coupe celles de cette appli ; on les rétablit dans Paramètres → Système. La liste est gardée après un redémarrage. Paramètres → Système → Notifications donne des horaires à « Ne pas déranger » : les notifications arrivent alors dans la liste sans s'afficher, sauf les alarmes et les alertes importantes.
- **Raccourcis clavier** : Paramètres → Clavier et langue. Cliquez sur un raccourci, puis appuyez sur la nouvelle touche ; « Aucun » le coupe et rend la touche aux autres applis. Si la touche sert déjà, les deux raccourcis échangent la leur. Les raccourcis cités dans ce guide sont ceux d'origine.
- **Couleur** : Paramètres → Apparence → Couleur d'accentuation, puis le rond multicolore pour choisir n'importe quelle couleur. Une couleur trop proche du fond des fenêtres est un peu retouchée, pour que boutons et textes restent lisibles.
- **Programmes .exe** (VM Intel/AMD seulement) : voir ci-dessous.
- **Musique, vidéos, PDF, archives** : un double-clic ouvre les MP3, MP4, WebM… dans le Lecteur, les PDF dans le Lecteur PDF (Ctrl + F pour chercher un mot ; le texte se sélectionne à la souris et se copie avec Ctrl + C, sauf dans les pages numérisées en image) ; un `.zip` propose de l'extraire, et le clic droit dans Fichiers offre « Compresser en .zip ».
- **Capture d'écran** : touche **Impr. écran**, ou l'appli « Capture d’écran » (avec retardateur). **Ctrl + Alt + R** enregistre l'écran en vidéo, avec le son de l'ordinateur et, si vous le cochez, le micro ; une pastille rouge dans la barre des tâches montre que ça tourne, un clic dessus arrête. L'enregistrement s'arrête aussi au verrouillage. **Ctrl + Alt + S** (ou Maj + Impr. écran) capture une zone ou une fenêtre. Images et vidéos (.webm) vont dans Images → Captures d’écran.
- **Applis par défaut** : Paramètres → Système. Choisissez l'appli qui ouvre les pages web, PDF, images, musiques, vidéos et textes : celle de Lumen OS ou une autre. Clic droit → « Ouvrir avec… » dans Fichiers pour un fichier précis.
- **Recherche** : le menu Démarrer trouve aussi les mots écrits dans vos textes, PDF et documents de bureau (Word, LibreOffice…). L'index reste sur l'ordinateur ; il se coupe dans Paramètres. Un PDF numérisé sans texte n'est pas reconnu.
- **Pavé tactile et souris** : Paramètres → Appareils : toucher pour cliquer, sens du défilement, vitesse, blocage pendant la frappe, souris de gaucher. Les touches lecture, pause, suivant et précédent pilotent le lecteur en cours, quelle que soit l'appli.
- **Santé du matériel** : Paramètres → Système : état de chaque disque, avec une alerte avant une panne annoncée. Les mises à jour des micrologiciels, quand le fabricant les propose, sont dans Paramètres → Mises à jour. Une machine virtuelle n'a rien à montrer ici.
- **Tester mon ordinateur** : appli du menu Démarrer, posée aussi sur le bureau en mode essai : un PC se vérifie depuis la clé USB, sans installer Lumen OS. Elle contrôle seule les pilotes, la carte graphique, l'écran, le Wi-Fi, le Bluetooth, le pavé tactile, la batterie et les disques, puis essaie avec vous le son, le micro, la caméra et la mise en veille.
  - **Rapport** : « Envoyer avec mon téléphone » affiche un QR code qui ouvre un e-mail déjà écrit, même sans Internet sur l'ordinateur. On peut aussi le copier ou l'enregistrer. Il ne contient ni nom, ni réseau, ni numéro de série. En mode essai, il disparaît à l'extinction : envoyez-le avant l'essai de veille.
  - **Mise en veille** : si l'ordinateur ne se réveille pas, gardez le bouton d'allumage appuyé dix secondes, puis rallumez-le. Lumen OS installé le note alors tout seul dans le rapport. Une machine virtuelle ne fait pas cet essai : elle ne se réveillerait pas.
- **Pilotes** : ils se mettent à jour avec le système, et ceux qu'une nouvelle version ajoute s'installent seuls dès qu'Internet est là. Paramètres → Mises à jour → Pilotes montre les cartes réseau, graphiques ou son qui n'en ont pas ; une notification prévient aussi.
  - **Carte NVIDIA** : le pilote libre est utilisé d'office. Un bouton installe le pilote officiel, plus rapide dans les jeux, si Debian le propose pour votre carte. Avec le démarrage sécurisé, notez le code affiché : au redémarrage, sur l'écran bleu, choisissez « Enroll MOK », « Continue », « Yes », tapez le code (rangée de chiffres du haut, sans Maj), puis « Reboot ». Si le pilote officiel ne démarre pas, Lumen OS reprend seul le pilote libre.
  - **PC très récent** : « Pilotes plus récents » installe un noyau, des micrologiciels et un affichage plus neufs. L'ancien noyau reste dans les options avancées du menu de démarrage. Le pilote officiel NVIDIA ne marche pas encore avec eux : c'est l'un ou l'autre.
- **Matériel** (Paramètres → Écran et Appareils) : résolution des écrans et deuxième écran (Étendre, Dupliquer, un seul ; sans réponse en 15 secondes, l'ancien affichage revient), taille de l'affichage de 100 à 200 % (choisie toute seule au premier démarrage sur un écran très fin, 4K par exemple), appareils Bluetooth (rechercher, associer, connecter, oublier), imprimantes. La luminosité suit les touches du clavier sur un portable. À la mise en veille, l'écran se verrouille.
- **Boutique** (icône de sac dans la barre des tâches) : des milliers d'applis Linux de Flathub (LibreOffice, VLC, GIMP, Spotify, Discord, Steam…), installées en un clic pour votre compte, sans mot de passe. Elles apparaissent ensuite dans le menu Démarrer, où un clic droit permet de les désinstaller ou de les ouvrir au démarrage. Sur un processeur ARM (un Mac M1 avec UTM, par exemple), certaines applis n'existent pas : leur éditeur ne les publie que pour PC. La Boutique le dit et propose autre chose quand c'est possible, comme la version web de Spotify ou de Discord. Une appli qui continue de tourner fenêtre fermée montre son icône à droite de la barre : un clic la rouvre, un clic droit permet de la quitter.
- **Mises à jour** : Paramètres → Mises à jour. Lumen OS vérifie seul quelques minutes après l'ouverture de session, puis toutes les 6 heures. « Tout installer » met à jour le système, les applis de la Boutique et Lumen OS lui-même (la signature du paquet téléchargé est vérifiée avant l'installation), avec une seule demande de mot de passe.
- **Coupure de courant et disque plein** : une mise à jour coupée en route se termine toute seule au démarrage suivant, avant l'écran de connexion (quelques minutes au plus). Lumen OS prévient quand le disque se remplit, et garde 300 Mo de côté pour que la session s'ouvre même quand il est plein : libérez alors de la place sans attendre. Une clé USB peut être débranchée dès que la copie est annoncée terminée.
- **Revenir en arrière** (Lumen OS installé depuis l'image ISO, disque Btrfs) : le système est copié tout seul avant chaque mise à jour, et les 5 dernières copies sont gardées. Si une mise à jour se passe mal : Paramètres → Mises à jour → « Revenir en arrière ». Si l'ordinateur ne s'ouvre plus : appuyez sur Échap au démarrage, puis choisissez « Revenir en arrière (avant une mise à jour) » et une copie ; Lumen OS propose ensuite de la garder. Vos fichiers personnels ne reculent jamais. Un Lumen OS installé avant cette nouveauté n'a pas ce découpage du disque : il faut le réinstaller pour en profiter.
- **Barre des tâches à votre goût** : Paramètres → Apparence → Barre des tâches (ou clic droit sur la barre). Trois tailles, et le bord de l'écran au choix : bas, haut, gauche ou droite. « Masquer automatiquement » laisse toute la place aux fenêtres : la barre revient quand la souris touche son bord, sauf pendant une vidéo ou un jeu en plein écran. Les applis de l'ordinateur suivent aussitôt.
- **Espaces** : donnez un nom à un bureau virtuel (« Travail », « Études », « Perso »…) et il garde sa couleur, son fond d'écran, sa barre des tâches, ses fichiers récents, ses notifications, son VPN et ses fenêtres d'une session à l'autre.
- **Annuler** : **Ctrl + Alt + U** montre ce que vous venez de faire (réglage, fenêtre fermée, fichier déplacé, icône retirée…) ; chaque geste s'annule seul.
- **Versions précédentes** : clic droit sur un document → « Versions précédentes ». Un curseur remonte le temps. Lumen OS garde seul les états de Documents et du Bureau ; cela ne remplace pas une sauvegarde, car tout reste sur le même disque.
- **Assistant** : **Ctrl + Alt + A**, son icône dans la barre des tâches, le widget « Assistant IA » (Ctrl + Alt + G), ou directement dans le menu Démarrer. Écrivez comme vous parlez : « retrouve ma facture de mars », « mets le mode nuit à 21 h », « rappelle-moi d'appeler Léa demain à 18 h ». Les façons indirectes de demander marchent aussi : « c'est trop fort », « je vois mal l'écran », « ne me dérange pas ». Dans le widget, la réponse s'affiche sur place, avec « Annuler » quand quelque chose a changé. Tout est compris sur l'ordinateur, sans Internet.
  - **Modèle facultatif** : bouton « Modèle… » de l'assistant. Il répond aux questions libres, rédige, traduit et résume un document. Deux choix : Qwen3.5 4B, 2,6 Go à télécharger (8 Go de mémoire conseillés), ou Qwen3.5 9B, 5,3 Go (12 Go de mémoire), aux textes un peu plus complets mais deux fois plus lent ; Lumen OS indique celui qui convient à l'ordinateur. Un ancien modèle déjà installé reste utilisable, sous « Anciennes versions », et se supprime au même endroit, comme un téléchargement inachevé, même si le moteur de l’assistant ne marche pas. Il tourne enfermé, sans réseau ni accès à vos fichiers, sauf le document que vous lui donnez. Il lui arrive de se tromper : vérifiez ses réponses. Une action qu'il propose attend toujours votre clic. Dans une machine virtuelle, il est lent.
  - **Carte graphique** : si l'ordinateur en a une avec assez de mémoire, le panneau « Modèle… » la montre avec un bouton « Comparer ». Lumen OS mesure alors le modèle sur le processeur, puis sur la carte (une à trois minutes), et ne garde la carte que si elle répond juste et plus vite. Si elle ne suit plus un jour, par exemple pendant un jeu, le processeur reprend tout seul.
- **Bureaux virtuels** : bouton à droite de la loupe ou **Ctrl + Alt + Tab** ; « Nouveau bureau », glisser une fenêtre sur un bureau pour l'y déplacer, **Ctrl + Alt + Page préc. / Page suiv.** pour passer d'un bureau à l'autre.
- **Presse-papiers** : **Ctrl + Alt + V** montre les derniers textes copiés, dans Lumen OS comme dans les autres applis ; un clic les recolle là où vous écriviez. Un fichier copié ou coupé dans Fichiers ou sur le bureau se colle dans une autre appli (gestionnaire de fichiers, messagerie…), et inversement, pour les fichiers du dossier personnel et des disques branchés. Un mot de passe copié depuis « Mots de passe », ou depuis un gestionnaire qui le signale, n'entre pas dans l'historique, ni ce qui est copié en navigation privée dans le Navigateur ; un mot de passe copié depuis une autre appli qui ne le signale pas y entre comme un texte ordinaire. L'historique se coupe dans Paramètres → Système. Dans une machine virtuelle au presse-papiers partagé, les textes copiés sur l'ordinateur hôte y entrent aussi.
- **Plusieurs écrans** : Lumen OS reste sur l'écran principal ; les autres affichent le fond d'écran et accueillent les fenêtres des applis.
- **Administration** : Paramètres → Administration : comptes, ouverture automatique de la session, nom de l'ordinateur, pare-feu et ports, services, place utilisée et nettoyage, erreurs du système. Le mot de passe est demandé à chaque action. En supprimant un compte, vous pouvez garder ses fichiers : ils sont rangés dans `/home/comptes-supprimes`, que seul un administrateur peut lire (`sudo ls /home/comptes-supprimes`).
- **Partages réseau** : appli « Partages réseau » (ou Fichiers → Réseau). Elle cherche les NAS et les autres ordinateurs, ou ouvre une adresse comme `nas.local/photos`. Le partage apparaît ensuite dans Fichiers. Son mot de passe est gardé, si vous le voulez, dans le coffre chiffré. Attention : un fichier supprimé sur un partage ne va pas dans la corbeille.
- **VPN** : Paramètres → Réseau → « Ajouter un VPN », avec le fichier WireGuard (`.conf`) ou OpenVPN (`.ovpn`) donné par votre fournisseur ou votre travail.
- **Numérisation** : appli « Numérisation », avec un scanner ou une imprimante multifonction, par câble ou sur le Wi-Fi : une ou plusieurs pages, enregistrées en PDF ou en images. La plupart des appareils récents marchent sans pilote ; certains modèles anciens ne sont pas reconnus.
- **Mots de passe** : le Navigateur propose de les enregistrer et les remplit d'un clic. Ils sont dans un coffre chiffré qui s'ouvre avec le mot de passe de votre compte et se ferme au verrouillage. L'appli « Mots de passe » les montre, en invente de solides, signale ceux qui sont faibles ou réutilisés, et sait importer ceux d'un autre navigateur (fichier CSV).
- **Accessibilité** : Paramètres → Accessibilité : contraste élevé, taille de l'affichage, loupe qui suit la souris, clavier à l'écran (**Ctrl + Alt + K**, dans toutes les applis et sur l'écran de verrouillage), lecteur d'écran Orca (à installer d'abord : `sudo apt install orca`).
- **Arrêt** : le bouton d'alimentation du menu Démarrer éteint ou redémarre la VM. « Mettre en veille » y verrouille et éteint seulement l'écran : une VM endormie ne se réveille ni au clavier, ni au bouton d'allumage. « Fermer la session » quitte Lumen OS : avec l'ouverture automatique, la session se rouvre aussitôt ; avec `LUMEN_AUTOLOGIN=0`, on revient à l'écran de connexion.
- **Verrouillage** : le mot de passe de votre compte déverrouille l'écran (vérifié par le système, comme à l'écran de connexion ; après 5 essais manqués, il faut patienter 30 secondes). **Ctrl + Alt + L** verrouille ; l'écran se verrouille aussi au démarrage, avant la mise en veille et seul après 10 minutes sans activité (Paramètres → Compte et sécurité ; jamais pendant une vidéo). Pendant le verrouillage, les fenêtres des autres applis sont masquées et ne reçoivent ni le clavier ni la souris ; elles reviennent au déverrouillage. Les autres écrans deviennent noirs. En mode essai (ISO), aucun mot de passe n'est demandé.
- **En cas de plantage** : si le bureau s'arrête brutalement, il se relance seul en quelques secondes, verrouillé, sans fermer vos autres applis.
- **Sécurité** : appli « Sécurité » du menu Démarrer. Elle montre l'état des protections et ce qu'il faut corriger.
  - **Antivirus** : les signatures se téléchargent toutes seules après la première connexion à Internet (plus de 100 Mo), puis se tiennent à jour. Tout fichier qui arrive dans Téléchargements ou sur le Bureau est analysé, ainsi que les programmes et documents d'une clé USB, et tout programme .exe ou .msi avant son lancement (la première fois, comptez une dizaine de secondes). Un téléchargement infecté part en quarantaine ; ailleurs, c'est vous qui décidez. Dans Fichiers, clic droit → « Rechercher des virus ».
  - **Quarantaine** : le fichier y est rendu illisible. « Restaurer » le rend à sa place s'il s'agit d'une erreur, et il n'est plus signalé.
  - **Limites** : le moteur est ClamAV, un logiciel libre qui reconnaît surtout les menaces déjà connues ; il ne surveille pas le comportement des programmes en marche. Une analyse utilise environ 1 Go de mémoire pendant qu'elle dure : avec 2 Go, elle peut échouer. Les fichiers de plus de 500 Mo ne sont pas analysés.
  - **Correctifs de sécurité automatiques** : ceux du système (Debian ou Ubuntu) s'installent une fois par jour, sans rien demander. L'appli Sécurité permet de les couper. Lumen OS lui-même ne se met à jour que si vous le demandez.
  - **Sites dangereux** : le Navigateur bloque les sites d'hameçonnage et les sites piégés connus. Les listes se téléchargent une fois par jour et sont consultées sur l'ordinateur : aucune adresse visitée n'est envoyée. Un site tout nouveau peut ne pas encore y être.
  - **Pages web isolées** : l'interface et les pages du Navigateur tournent dans un bac à sable. Si un problème d'affichage en vient, `LUMEN_ISOLEMENT=0` dans `/etc/environment` le coupe.
- **Confidentialité** : appli « Confidentialité » : quelle appli s'est servie de la caméra, du micro ou d'Internet, et quand. Un clic lui coupe l'accès. Un témoin s'allume dans la barre des tâches tant que la caméra ou le micro servent.
- **Fenêtre protégée** : dans Confidentialité, pour une appli installée par un `.deb` ou un `.AppImage`. Elle s'ouvre dans un écran et un dossier à elle, et ne voit ni ce que vous tapez ailleurs, ni le reste de l'écran, ni vos fichiers. Ce qu'elle enregistre dans Téléchargements arrive dans un dossier à son nom ; vous pouvez lui permettre d'autres dossiers. Pour y coller, utilisez Ctrl + V. Elle repart de zéro la première fois, et retrouve ses réglages d'avant si vous coupez la protection. Les jeux et la capture d'écran peuvent mal marcher ainsi.
- **Pare-feu** : actif d'office (connexions entrantes refusées). `sudo ufw allow <port>` ouvre un port, par exemple pour un serveur.
- **Sauvegarde** : Paramètres → Sauvegarde. « Sauvegarder » range Bureau, Documents, Images, Musique, Vidéos et vos réglages (pas les téléchargements, ni les dossiers créés ailleurs) dans une archive du dossier Sauvegardes, sur l'ordinateur ou sur un disque externe (conseillé : vos fichiers survivent alors à une panne). La sauvegarde automatique, chaque jour ou chaque semaine, est à activer au même endroit ; elle garde les 3 dernières et efface les plus anciennes. « Restauration » remet les fichiers, les réglages ou les deux, sans jamais remplacer un fichier actuel : l'ancienne version est posée à côté, avec « (sauvegarde) ». « Protéger par un mot de passe » chiffre les sauvegardes suivantes (fichiers `.lumensav`) : sans ce mot de passe, personne ne peut les ouvrir, vous non plus. Notez-le ailleurs que sur l'ordinateur.
- **Alimentation** : Paramètres → Alimentation : modes Économie, Équilibré et Performances (selon l'ordinateur), économiseur automatique à 20 % de batterie, extinction de l'écran, veille sur secteur et sur batterie, alertes à 20 % et 10 %. L'écran ne s'éteint pas pendant une vidéo, et l'ordinateur ne s'endort pas tant qu'une appli joue du son (film dans Firefox, appel…). Un film sans son dans une autre appli n'est pas reconnu.
- **Clavier, langue et heure** : Paramètres → Clavier et langue. L'heure est réglée par Internet, ou à la main. Le clavier change tout de suite, seulement pour votre session ; un bouton l'applique aussi à l'écran de connexion. La langue des autres applis et le fuseau horaire demandent votre mot de passe et s'appliquent à la prochaine ouverture de session.
- **Son** : Paramètres → Son (ou la flèche à côté du volume) : sortie audio (haut-parleurs, casque, HDMI, Bluetooth), micro et son niveau.
- **Chrome, Chromium, Brave et Edge** : ils prennent la barre de titre et les boutons de Lumen OS. Pour retrouver les leurs : clic droit en haut de leur fenêtre, à côté des onglets, puis décocher « Utiliser la barre de titre et les bordures du système » ; ce choix est gardé. Si une extension volumineuse (AdBlock) se télécharge sans s'installer, mettez Lumen OS à jour, puis redémarrez.
- **Mode nuit** : Paramètres → Écran, avec des horaires automatiques. Il teinte tout l'écran, autres applis comprises, quand la carte graphique le permet.
- **Clés USB et disques externes** : ils apparaissent dans Fichiers, avec « Éjecter ». Clic droit → « Formater… » efface tout le disque et le prépare, en exFAT ou en FAT32. Le disque de l'ordinateur n'est jamais proposé.
- **Téléphone** : branché en USB et déverrouillé, il apparaît dans Fichiers → Téléphones. Sur Android, choisissez « Transfert de fichiers » dans la notification USB du téléphone ; sur iPhone, touchez « Se fier » ; seules ses photos sont visibles. Un fichier supprimé sur le téléphone ne va pas dans la corbeille.
- **Téléphone sans câble** : appli « Téléphone ». Scannez le QR code avec l'appareil photo du téléphone, sur le même Wi-Fi : une page s'ouvre pour échanger photos, fichiers et textes, sans rien installer. Tout est chiffré avec la clé du QR code, et le lien se coupe en fermant l'appli. Dans une machine virtuelle, il faut un réseau « ponté » (bridge) pour que le téléphone la voie.
- **Photos** : l'appli « Photos » range par mois les images et vidéos du dossier Images. « Importer » copie les nouvelles photos d'un téléphone branché, sans rien y effacer. Clic droit → « Recadrer… » coupe ou tourne une photo, toujours dans une copie.
- **Caméra et Dictaphone** : photos et vidéos vont dans Images → Caméra, les enregistrements dans Documents → Enregistrements vocaux. Caméra et micro s'éteignent dès que l'écran est verrouillé. Dans une machine virtuelle, il faut d'abord lui donner accès à la caméra et au micro.
- **Votre photo** : comme fond d'écran (Paramètres → Apparence) ou comme image du compte.
- **Émojis** : **Ctrl + Alt + J**, avec une recherche en français, dans toutes les applis.
- **Plusieurs comptes** : « Changer de compte », dans le menu d'alimentation ou sur l'écran de verrouillage, garde vos applis ouvertes. Au retour, votre mot de passe est demandé deux fois : à l'écran de connexion, puis par Lumen OS.
- **Impression** : bouton « Imprimer » dans Bloc-notes, Dessin, Visionneuse et Lecteur PDF.
- **Mémoire** : une partie de la mémoire est compressée automatiquement, ce qui laisse plus d'applis ouvertes sur un ordinateur de 4 Go ou moins.
- **Fluidité** : sans carte graphique (machine virtuelle), Lumen OS allège seul ses effets (flou, animations). Sur un petit PC, il retire seulement les derniers flous calculés en direct si l’affichage ralentit : les grands panneaux gardent leur verre dépoli, préparé une seule fois d’après le fond d’écran. Paramètres → Apparence → « Effets visuels » pour choisir.

Raccourcis utiles : **Alt + Tab** passe d'une appli à l'autre, **Alt + F4** ferme l'appli active, **Ctrl + Alt + Espace** ramène le bureau Lumen OS devant.

### Installer des applis .deb et .AppImage

Cherchez d'abord l'appli dans la Boutique : c'est le plus simple, et elle s'y met à jour. Si elle n'y est pas :

1. Téléchargez le fichier fait pour votre processeur : `amd64` ou `x86_64` sur un PC, `arm64` ou `aarch64` dans une machine virtuelle sur Mac à puce Apple. Lumen OS vous prévient si ce n'est pas le bon.
2. Dans Fichiers, double-cliquez dessus, puis confirmez. L'antivirus l'examine d'abord.
   - `.deb` : le mot de passe d'un administrateur est demandé, car l'appli s'installe pour tout l'ordinateur.
   - `.AppImage` : pas de mot de passe, l'appli est pour vous seul, et elle s'ouvre aussitôt.
3. L'appli est dans le menu Démarrer. Pour la retirer : clic droit, puis « Désinstaller ».

Pour mettre à jour une appli `.AppImage`, téléchargez la nouvelle version et double-cliquez dessus : elle remplace l'ancienne. Les fichiers `.rpm`, `.dmg` et `.apk` sont faits pour d'autres systèmes.

### Installer des programmes .exe

Le script installe Wine, une couche de compatibilité qui fait tourner les programmes .exe et .msi sans le système d'origine.

1. Téléchargez l'installateur (par exemple avec Firefox) : il arrive dans votre dossier de téléchargements (« Téléchargements » ou « Downloads »).
2. Dans Fichiers, double-cliquez sur le `.exe` ou le `.msi`, puis confirmez.
3. Le tout premier lancement prépare l'environnement des programmes .exe (une minute environ). Wine peut alors proposer d'installer « Wine Mono » ou « Gecko » : acceptez, certains programmes en ont besoin.
4. Suivez l'installateur comme d'habitude. Le programme installé apparaît ensuite dans le menu Démarrer (« Toutes les applis » ou la recherche).

Pour désinstaller un programme ou régler la compatibilité : Paramètres → Système → « Programmes .exe ».

Ce qui marche bien : la plupart des logiciels courants (Notepad++, 7-Zip, VLC, Paint.NET, anciens jeux…) et beaucoup de jeux récents. Ce qui ne marche pas : les jeux avec anti-triche, les antivirus, les pilotes, et certaines versions récentes de grosses suites (Office, Adobe). Avant d'installer un logiciel, sa compatibilité se vérifie sur <https://appdb.winehq.org>.

### Dans une machine virtuelle sur Mac à puce Apple (ARM)

Les programmes .exe sont faits pour les processeurs Intel et AMD : ici, ils doivent être traduits. Au premier double-clic sur un `.exe`, Lumen OS propose d'ajouter ce qu'il faut (aussi dans Paramètres → Système → « Programmes .exe »). Il faut Lumen OS installé, pas en mode essai, 500 Mo à télécharger et 7 Go libres : 3 Go pour le système, puis 2,6 Go par compte au premier programme.

- Essayés sur un serveur ARM : 7-Zip, PuTTY, Notepad++, VLC, SumatraPDF, KeePass, VSCodium et le jeu 2D Teeworlds s'ouvrent. Un calcul tourne à 60 à 80 % de la vitesse du processeur. Les applis .NET comme KeePass mettent une dizaine de secondes à s'ouvrir.
- Prenez la version 64 bits (x64) quand il y a le choix : elle est un peu plus rapide.
- Les jeux 3D ont peu de chances de marcher : UTM ne donne pas à la machine virtuelle l'accélération qu'ils demandent.
- Le traducteur est [Hangover](https://github.com/AndreRH/hangover) (Wine et FEX), dans une version encore en préparation. Lumen OS en fixe la version et la vérifie ; il la met à jour avec lui.

## En cas de problème

- **Écran noir ou retour à l'écran de connexion** : appuyez sur **Ctrl + Alt + F3**, connectez-vous, puis lisez `~/.xsession-errors`. Pour réessayer : `sudo systemctl restart lightdm`.
- **Mode essai de l'ISO : l'écran de connexion demande un mot de passe** : le compte d'essai est `lumen`, mot de passe `live`.
- **Écran blanc à l'ouverture de la session** : sans carte graphique accélérée, Lumen OS passe tout seul au rendu sans accélération dans une machine virtuelle. Sur un PC dont la carte graphique pose problème, choisissez « affichage de secours » au démarrage de l'ISO. À l'inverse, pour forcer l'accélération dans une VM qui la gère, ajoutez la ligne `export LUMEN_GPU=1` dans le fichier `~/.xsessionrc`.
- **Image trop petite ou floue** : dans VirtualBox, mettez le contrôleur graphique sur VMSVGA et agrandissez la fenêtre ; dans UTM, passez en plein écran. Avec la résolution « Automatique » (Paramètres → Écran), Lumen OS suit la taille de la fenêtre. La même liste propose les tailles courantes, et « Personnalisée… » accepte n'importe quelle taille.
- **Image pixelisée sur un Mac à écran Retina (UTM)** : par défaut, UTM agrandit l'image de la machine virtuelle. Dans Lumen OS, ouvrez Paramètres → Écran et choisissez la résolution **« Écran très fin »** : elle double le nombre de pixels, et la taille des textes suit toute seule (200 %). Dans les réglages d'UTM, le filtre « Linéaire » donne alors un meilleur résultat que « Au plus proche ». L'image demande plus de travail au processeur. Si elle reste floue, mettez UTM à jour : la version 5.0.9 avait un défaut d'affichage, retiré dans la 5.0.9-2.
- **Pas de son** : vérifiez que la carte son de la VM est activée (VirtualBox : Configuration → Son ; UTM : « Sound » sur intel-hda ou virtio).
- **« sudo : commande introuvable » ou « n'est pas dans le fichier sudoers »** : un mot de passe root a été défini à l'installation. Tapez `su -`, puis le mot de passe root, et lancez les commandes sans `sudo`, en ajoutant `LUMEN_USER=votre_nom` devant `bash`.
- **Mettre à jour Lumen OS** : relancez la commande d'installation du script, elle installe la dernière version publiée (aussi sur un Lumen OS installé depuis l'ISO, Intel/AMD).
- **Un programme .exe ne démarre pas** : vérifiez sa compatibilité sur appdb.winehq.org. Lancez-le depuis le Terminal pour voir l'erreur : `wine chemin/vers/setup.exe` (par exemple `wine ~/Downloads/setup.exe`).
- **Désinstaller** : `sudo apt remove lumen-os` puis `sudo rm /etc/lightdm/lightdm.conf.d/50-lumen-os.conf`.

## Limites

- Comme SteamOS ou ChromeOS, Lumen OS s'appuie sur le noyau Linux et sur Debian, cachés sous son bureau : pilotes, sécurité et applis Linux viennent de là. Les programmes .exe passent par une couche de compatibilité : la plupart marchent, pas tous.
- À chaque version, chaque image est installée automatiquement dans une machine virtuelle (démarrage sécurisé actif sur PC), puis le système installé est essayé : mot de passe, antivirus, administration, mise à jour, retour en arrière. Une image qui échoue n'est pas publiée. Elles n'ont pas encore été essayées sur de vrais PC ni dans chaque logiciel de virtualisation.
- L'image `arm64` est faite pour les machines virtuelles (UTM, Parallels, VMware sur Mac à puce Apple). Elle ne démarre pas sur un Raspberry Pi ni directement sur un Mac : pour ces cartes, installez une Debian arm64 puis Lumen OS avec le script (méthode 2). Les programmes .exe y sont traduits, donc plus lents ; cela n'a pas encore été essayé dans UTM sur un vrai Mac.
- Le script a été testé sur Debian dans un conteneur, et la session complète (Openbox, son, réseau simulé) sous un écran virtuel. Il n'a pas encore été essayé dans chacun des logiciels de virtualisation listés ci-dessus : signalez tout problème dans les [issues du dépôt](https://github.com/Aurel943/osLumen/issues).
