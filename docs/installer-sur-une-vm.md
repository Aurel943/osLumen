# Installer Lumen OS sur une machine virtuelle

Lumen OS s'installe par-dessus un Linux minimal (Debian ou Ubuntu, sans bureau). Un script installe le serveur graphique, le son, le réseau et Lumen OS. À chaque démarrage, la machine ouvre ensuite directement le bureau Lumen OS, en plein écran.

Il faut compter une vingtaine de minutes, surtout pour installer Debian.

## 1. Ce qu'il vous faut

| Votre ordinateur | Logiciel de virtualisation (gratuit) | Image Debian à télécharger |
| --- | --- | --- |
| Windows ou Linux (processeur Intel/AMD) | [VirtualBox](https://www.virtualbox.org/wiki/Downloads) | `debian-13.x.x-amd64-netinst.iso` |
| Mac avec puce Apple (M1, M2, M3…) | [UTM](https://mac.getutm.app/) | `debian-13.x.x-arm64-netinst.iso` |
| Mac Intel | VirtualBox ou UTM | `debian-13.x.x-amd64-netinst.iso` |
| Linux | GNOME Boxes ou virt-manager (QEMU/KVM) | `debian-13.x.x-amd64-netinst.iso` |
| Windows Pro | Hyper-V (déjà inclus) ou VirtualBox | `debian-13.x.x-amd64-netinst.iso` |

L'image Debian se télécharge sur <https://www.debian.org/distrib/netinst> (« petit CD », environ 700 Mo). Prenez **amd64** pour un PC ou un Mac Intel, **arm64** pour un Mac à puce Apple.

Debian 12, Ubuntu Server 22.04 et Ubuntu Server 24.04 marchent aussi.

## 2. Créer la machine virtuelle

Réglages conseillés : **2 processeurs**, **4 Go de mémoire** (2 Go au minimum), **20 Go de disque**, réseau par défaut (NAT).

- **VirtualBox** : Nouvelle → choisissez l'image ISO → cochez « Skip Unattended Installation » (« Ignorer l'installation automatique ») → réglez mémoire, processeurs et disque. Dans Configuration → Affichage, mettez la mémoire vidéo à 128 Mo et le contrôleur graphique **VMSVGA**.
- **UTM (Mac)** : « Créer une nouvelle machine virtuelle » → Virtualiser → Linux → choisissez l'image ISO arm64. Laissez « Display » sur l'affichage par défaut (virtio-gpu).
- **GNOME Boxes** : « + » → choisissez le fichier ISO → personnalisez la mémoire si besoin.
- **Hyper-V** : Création rapide → source locale (l'ISO). Dans les paramètres de la machine, **désactivez le démarrage sécurisé** (ou choisissez le modèle « Autorité de certification UEFI Microsoft »), sinon Debian ne démarre pas.

## 3. Installer Debian (sans bureau)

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

## 4. Installer Lumen OS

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

Au redémarrage, la session Lumen OS s'ouvre toute seule sur l'écran de verrouillage : cliquez ou appuyez sur une touche.

### Options du script

À placer avant `bash`, par exemple `curl … | sudo LUMEN_AUTOLOGIN=0 bash` :

- `LUMEN_AUTOLOGIN=0` : garder l'écran de connexion au lieu d'ouvrir la session automatiquement (on y choisit la session « Lumen OS »).
- `LUMEN_USER=nom` : compte qui ouvrira la session, si ce n'est pas le vôtre.
- `LUMEN_DEB=/chemin/lumen-os.deb` : installer un paquet déjà téléchargé.

## 5. Ce qui marche dans la VM

- **Volume** : le curseur des paramètres rapides et le bouton muet pilotent le vrai son de la machine (PipeWire). Les touches de volume du clavier marchent aussi.
- **Réseau** : la VM passe par un câble virtuel. L'icône réseau indique la connexion, mais la liste Wi-Fi reste vide : c'est normal, une VM n'a pas de carte Wi-Fi. Sur un vrai PC installé de la même façon, la liste des réseaux et la connexion avec mot de passe marchent (NetworkManager).
- **Fichiers** : ce sont les vrais fichiers de votre dossier personnel dans la VM. Les suppressions vont à la corbeille.
- **Terminal** : un vrai shell Linux.
- **Applis** : le menu Démarrer liste les applis installées (par exemple Firefox, installé par le script) et les lance dans leur propre fenêtre.
- **Programmes .exe** (VM Intel/AMD seulement) : voir ci-dessous.
- **Arrêt** : le bouton d'alimentation du menu Démarrer éteint, redémarre ou met en veille la VM. « Fermer la session » quitte Lumen OS : avec l'ouverture automatique, la session se rouvre aussitôt ; avec `LUMEN_AUTOLOGIN=0`, on revient à l'écran de connexion.
- **Code de verrouillage** : Paramètres → Compte → « Code de verrouillage » ; **Ctrl + Alt + L** verrouille l'écran.

Raccourcis utiles : **Alt + Tab** passe d'une appli à l'autre, **Alt + F4** ferme l'appli active, **Ctrl + Alt + Espace** ramène le bureau Lumen OS devant.

### Installer des programmes .exe

Le script installe Wine, une couche de compatibilité qui fait tourner les programmes .exe et .msi sans le système d'origine.

1. Téléchargez l'installateur (par exemple avec Firefox) : il arrive dans votre dossier de téléchargements (« Téléchargements » ou « Downloads »).
2. Dans Fichiers, double-cliquez sur le `.exe` ou le `.msi`, puis confirmez.
3. Le tout premier lancement prépare l'environnement des programmes .exe (une minute environ). Wine peut alors proposer d'installer « Wine Mono » ou « Gecko » : acceptez, certains programmes en ont besoin.
4. Suivez l'installateur comme d'habitude. Le programme installé apparaît ensuite dans le menu Démarrer (« Toutes les applis » ou la recherche).

Pour désinstaller un programme ou régler la compatibilité : Paramètres → Système → « Programmes .exe ».

Ce qui marche bien : la plupart des logiciels courants (Notepad++, 7-Zip, VLC, Paint.NET, anciens jeux…) et beaucoup de jeux récents. Ce qui ne marche pas : les jeux avec anti-triche, les antivirus, les pilotes, et certaines versions récentes de grosses suites (Office, Adobe). Avant d'installer un logiciel, sa compatibilité se vérifie sur <https://appdb.winehq.org>.

Les programmes .exe demandent un processeur Intel ou AMD : ils ne marchent pas dans une VM arm64 (UTM sur Mac à puce Apple).

## 6. En cas de problème

- **Écran noir ou retour à l'écran de connexion** : appuyez sur **Ctrl + Alt + F3**, connectez-vous, puis lisez `~/.xsession-errors`. Pour réessayer : `sudo systemctl restart lightdm`.
- **Image trop petite ou floue** : dans VirtualBox, mettez le contrôleur graphique sur VMSVGA et agrandissez la fenêtre ; dans UTM, passez en plein écran. La taille de l'écran suit la fenêtre grâce à `spice-vdagent` ou `open-vm-tools`, installés par le script.
- **Pas de son** : vérifiez que la carte son de la VM est activée (VirtualBox : Configuration → Son ; UTM : « Sound » sur intel-hda ou virtio).
- **« sudo : commande introuvable » ou « n'est pas dans le fichier sudoers »** : un mot de passe root a été défini à l'installation. Tapez `su -`, puis le mot de passe root, et lancez les commandes sans `sudo`, en ajoutant `LUMEN_USER=votre_nom` devant `bash`.
- **Mettre à jour Lumen OS** : relancez la commande d'installation, elle installe la dernière version publiée.
- **Un programme .exe ne démarre pas** : vérifiez sa compatibilité sur appdb.winehq.org. Lancez-le depuis le Terminal pour voir l'erreur : `wine chemin/vers/setup.exe` (par exemple `wine ~/Downloads/setup.exe`).
- **Désinstaller** : `sudo apt remove lumen-os` puis `sudo rm /etc/lightdm/lightdm.conf.d/50-lumen-os.conf`.

## Limites

- Lumen OS est un bureau qui tourne au-dessus de Linux, pas un système complet à part : le noyau, les pilotes et les applis viennent de Debian ou d'Ubuntu.
- Le script a été testé sur Debian dans un conteneur, et la session complète (Openbox, son, réseau simulé) sous un écran virtuel. Il n'a pas encore été essayé dans chacun des logiciels de virtualisation listés ci-dessus : signalez tout problème dans les [issues du dépôt](https://github.com/Aurel943/osLumen/issues).
