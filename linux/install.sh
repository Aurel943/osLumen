#!/usr/bin/env bash
# Transforme une Debian 12/13 ou une Ubuntu 22.04/24.04 fraîchement installée (sans bureau) en machine Lumen OS :
# serveur graphique, son, réseau, programmes .exe (Wine), Lumen OS, et ouverture de session automatique sur Lumen OS.
#
#   curl -fsSL https://github.com/Aurel943/osLumen/releases/latest/download/install.sh | sudo bash
#
# Variables facultatives :
#   LUMEN_USER=nom        compte qui ouvrira la session (par défaut : celui qui lance sudo)
#   LUMEN_AUTOLOGIN=0     garder l'écran de connexion (sinon la session s'ouvre toute seule)
#   LUMEN_DEB=/chemin.deb installer ce paquet au lieu de télécharger la dernière version
#   LUMEN_EXE=0           ne pas installer la prise en charge des programmes .exe (Wine)
set -euo pipefail

REPO="Aurel943/osLumen"
say() { printf '\n\033[1;36m==> %s\033[0m\n' "$*"; }
die() { printf '\n\033[1;31mErreur : %s\033[0m\n' "$*" >&2; exit 1; }

[ "$(id -u)" = 0 ] || die "lancez ce script avec sudo (sudo bash install.sh)."
[ -r /etc/os-release ] || die "système non reconnu."
# shellcheck source=/dev/null
. /etc/os-release
case " ${ID:-} ${ID_LIKE:-} " in *" debian "*|*" ubuntu "*) ;; *) die "Debian 12/13 ou Ubuntu 22.04/24.04 nécessaire (système trouvé : ${PRETTY_NAME:-inconnu})." ;; esac

ARCH="$(dpkg --print-architecture)"
case "$ARCH" in amd64|arm64) ;; *) die "architecture $ARCH non prise en charge (amd64 ou arm64)." ;; esac

# Compte qui utilisera Lumen OS.
USER_NAME="${LUMEN_USER:-${SUDO_USER:-}}"
if [ -z "$USER_NAME" ] || [ "$USER_NAME" = root ]; then
  # Premier vrai compte : dossier dans /home et shell de connexion.
  USER_NAME="$(getent passwd | awk -F: '$3 >= 1000 && $3 < 60000 && $6 ~ /^\/home\// && $7 !~ /(nologin|false)$/ && !u { u = $1 } END { print u }')"
fi
if [ -z "$USER_NAME" ] || ! id "$USER_NAME" >/dev/null 2>&1; then
  die "aucun compte utilisateur trouvé : créez-en un (adduser prenom) puis relancez."
fi

export DEBIAN_FRONTEND=noninteractive
say "Mise à jour de la liste des paquets"
apt-get update -q

# Paquet réellement installable (une simple mention dans les dépôts ne suffit pas).
have() { LC_ALL=C apt-cache policy "$1" 2>/dev/null | grep "Candidate: [^(]" >/dev/null; }
first() { for p in "$@"; do if have "$p"; then echo "$p"; return; fi; done; }

PKGS=(xserver-xorg xinit x11-xserver-utils xauth dbus-x11 lightdm lightdm-gtk-greeter openbox xdg-utils
      network-manager pipewire pipewire-pulse wireplumber
      fonts-noto-core fonts-noto-color-emoji curl ca-certificates)
PKGS+=("$(first polkitd policykit-1)")
# Navigateur web : Firefox ESR sur Debian, GNOME Web ailleurs (le Firefox d'Ubuntu passe par snap).
PKGS+=("$(first firefox-esr epiphany-browser)")
# Confort dans une machine virtuelle : presse-papiers et taille d'écran automatique (SPICE, VMware).
for p in spice-vdagent open-vm-tools-desktop; do have "$p" && PKGS+=("$p"); done
# Heure réglée par Internet, sauf si un autre service s'en charge déjà.
dpkg-query -W -f '${Status}\n' chrony ntpsec ntp openntpd 2>/dev/null | grep 'ok installed' >/dev/null || { have systemd-timesyncd && PKGS+=(systemd-timesyncd); }
# Boutique d'applis (Flatpak) et fenêtre de mot de passe des mises à jour.
for p in flatpak lxpolkit; do have "$p" && PKGS+=("$p"); done
# Sécurité : antivirus, correctifs automatiques, bacs à sable, pare-feu. Matériel : luminosité, Bluetooth, imprimantes, clés USB ; codecs pour le Lecteur (MP3, H.264…). Partages réseau, scanners et VPN.
for p in clamav clamav-freshclam unattended-upgrades apparmor bubblewrap xdg-dbus-proxy ufw brightnessctl bluez cups system-config-printer udisks2 exfatprogs dosfstools ntfs-3g \
         gstreamer1.0-plugins-good gstreamer1.0-plugins-bad gstreamer1.0-libav \
         gvfs-daemons gvfs-backends gvfs-fuse libglib2.0-bin avahi-daemon avahi-utils libnss-mdns sane-utils sane-airscan wireguard-tools openvpn network-manager-openvpn; do have "$p" && PKGS+=("$p"); done
# Apparence des autres applis, applis par défaut, autonomie, mémoire compressée, micrologiciels, recherche dans les PDF, vidéo de l'écran, calcul sur la carte graphique (assistant).
for p in xsettingsd gsettings-desktop-schemas dconf-gsettings-backend adwaita-icon-theme shared-mime-info xdg-desktop-portal xdg-desktop-portal-gtk \
         power-profiles-daemon systemd-zram-generator fwupd fwupd-signed "fwupd-$ARCH-signed" poppler-utils \
         gstreamer1.0-tools gstreamer1.0-plugins-base gstreamer1.0-pulseaudio gstreamer1.0-x \
         mesa-vulkan-drivers libvulkan1; do have "$p" && PKGS+=("$p"); done

say "Installation du bureau de base (Xorg, son, réseau, navigateur)"
apt-get install -y -q --no-install-recommends "${PKGS[@]}"
# Correctifs de sécurité automatiques, sauf si un choix a déjà été fait dans l'appli Sécurité.
auto=/etc/apt/apt.conf.d/90lumen-maj-auto
if command -v unattended-upgrade >/dev/null && [ ! -e "$auto" ]; then
  printf 'APT::Periodic::Update-Package-Lists "1";\nAPT::Periodic::Unattended-Upgrade "1";\n' > "$auto"
fi

# Signatures de l'antivirus : le service permanent suffit ; le second, lancé en même temps, échoue à chaque démarrage.
systemctl disable clamav-freshclam-once.timer clamav-freshclam-once.service >/dev/null 2>&1 || true

# Programmes .exe : couche de compatibilité Wine, 64 et 32 bits (beaucoup d'installateurs sont en 32 bits).
# Seulement sur processeur Intel/AMD (sur ARM : à la demande, par lumen-exe) ; LUMEN_EXE=0 pour s'en passer.
if [ "$ARCH" = amd64 ] && [ "${LUMEN_EXE:-1}" != 0 ]; then
  say "Installation de la prise en charge des programmes .exe (Wine)"
  dpkg --add-architecture i386
  apt-get update -q
  EXE_PKGS=()
  for p in wine wine64 wine32:i386 fonts-liberation; do have "$p" && EXE_PKGS+=("$p"); done
  if [ "${#EXE_PKGS[@]}" -gt 0 ] && apt-get install -y -q "${EXE_PKGS[@]}"; then :; else
    printf '\nAttention : les programmes .exe ne pourront pas être lancés (Wine introuvable dans les dépôts).\n' >&2
  fi
fi

DEB="${LUMEN_DEB:-}"
if [ -z "$DEB" ]; then
  DEB="$(mktemp --suffix=.deb)"
  say "Téléchargement de Lumen OS ($ARCH)"
  curl -fL --retry 3 -o "$DEB" "https://github.com/$REPO/releases/latest/download/lumen-os_${ARCH}.deb" \
    || die "téléchargement impossible. Vérifiez la connexion Internet de la machine."
  chmod 644 "$DEB"
fi
say "Installation de Lumen OS"
apt-get install -y -q "$DEB"

[ -f /usr/share/xsessions/lumen-os.desktop ] || die "la session Lumen OS n'a pas été installée (paquet trop ancien ?)."

say "Ouverture de session sur Lumen OS"
mkdir -p /etc/lightdm/lightdm.conf.d
{
  echo "[Seat:*]"
  echo "user-session=lumen-os"
  if [ "${LUMEN_AUTOLOGIN:-1}" != 0 ]; then
    echo "autologin-user=$USER_NAME"
    echo "autologin-session=lumen-os"
    echo "autologin-user-timeout=0"
  fi
} > /etc/lightdm/lightdm.conf.d/50-lumen-os.conf
groupadd -f autologin
usermod -aG autologin,audio,video,netdev "$USER_NAME" 2>/dev/null || usermod -aG autologin,audio,video "$USER_NAME"
echo /usr/sbin/lightdm > /etc/X11/default-display-manager

if [ -d /run/systemd/system ]; then
  systemctl set-default graphical.target >/dev/null
  systemctl enable lightdm >/dev/null 2>&1 || true
  systemctl enable NetworkManager >/dev/null 2>&1 || true
fi

# Pare-feu : connexions entrantes refusées, sortantes permises. SSH reste ouvert s'il est installé,
# pour ne pas couper l'accès à une machine administrée à distance.
if command -v ufw >/dev/null 2>&1; then
  say "Activation du pare-feu"
  if [ -e /usr/sbin/sshd ]; then ufw allow OpenSSH >/dev/null 2>&1 || ufw allow 22/tcp >/dev/null 2>&1 || true; fi
  ufw default deny incoming >/dev/null 2>&1 || true
  ufw default allow outgoing >/dev/null 2>&1 || true
  ufw --force enable >/dev/null 2>&1 || echo "  (pare-feu non activé : activez-le plus tard avec « sudo ufw enable »)"
fi

say "Lumen OS est installé pour « $USER_NAME »."
echo "Redémarrez la machine pour l'ouvrir :  sudo reboot"
