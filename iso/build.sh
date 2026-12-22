#!/usr/bin/env bash
# Fabrique l'image ISO de Lumen OS avec live-build, pour le processeur de la machine qui la construit
# (amd64 : PC Intel ou AMD ; arm64 : machines virtuelles sur Mac à puce Apple) : mode essai, installateur graphique,
# écrans de démarrage et d'installation aux couleurs de Lumen OS.
#
#   sudo iso/build.sh chemin/lumen-os_ARCH.deb [dossier_de_sortie]
#
# Demande : live-build (version Debian 13), debootstrap, rsvg-convert (librsvg2-bin), xorriso, apt-utils.
# Variables : LUMEN_ISO_WORK (dossier de travail, /tmp/lumen-iso), LUMEN_MIRROR (miroir Debian).
set -euo pipefail

die() { printf 'Erreur : %s\n' "$*" >&2; exit 1; }
HERE="$(cd "$(dirname "$0")" && pwd)"
[ "$(id -u)" = 0 ] || die "lancez ce script en root (sudo)."
[ -f "${1:-}" ] || die "indiquez le paquet .deb de Lumen OS."
DEB="$(realpath "$1")"
ARCH="$(dpkg --print-architecture)"
case "$ARCH" in amd64) CHARGEURS="grub-pc grub-efi" ;; arm64) CHARGEURS="grub-efi" ;; *) die "processeur $ARCH non pris en charge." ;; esac
[ "$(dpkg-deb -f "$DEB" Architecture)" = "$ARCH" ] || die "ce paquet n'est pas pour $ARCH."
OUT="$(realpath -m "${2:-$PWD}")"
WORK="${LUMEN_ISO_WORK:-/tmp/lumen-iso}"
MIRROR="${LUMEN_MIRROR:-http://deb.debian.org/debian/}"
for t in lb debootstrap rsvg-convert xorriso apt-ftparchive; do command -v "$t" >/dev/null || die "outil manquant : $t"; done

rm -rf "$WORK"
mkdir -p "$WORK" "$OUT"
cd "$WORK"

lb config \
  --mode debian --distribution trixie --architectures "$ARCH" \
  --archive-areas "main contrib non-free-firmware" \
  --mirror-bootstrap "$MIRROR" --mirror-chroot "$MIRROR" --mirror-binary "$MIRROR" \
  --debian-installer none --binary-images iso-hybrid --bootloaders "$CHARGEURS" \
  --apt-recommends false --firmware-chroot false --firmware-binary false --memtest none \
  --iso-application "Lumen OS" --iso-publisher "Lumen OS" --iso-volume "LUMEN_OS" --image-name lumen-os \
  --bootappend-live "boot=live components quiet splash loglevel=3 locales=fr_FR.UTF-8 keyboard-layouts=fr timezone=Europe/Paris username=lumen user-fullname=Lumen hostname=lumen"

# Réglages de Lumen OS (paquets, hooks, fichiers, menus de démarrage) par-dessus la configuration par défaut.
cp -a "$HERE/config/." config/
mkdir -p config/packages.chroot
cp "$DEB" "config/packages.chroot/lumen-os_$ARCH.deb"

# Images de la marque, à partir des SVG.
B="$HERE/branding" I=config/includes.chroot_after_packages
png() { rsvg-convert -w "$2" -h "$3" -o "$4" "$B/$1"; }
mkdir -p "$I/usr/share/lumen-os" "$I/usr/share/plymouth/themes/lumen" "$I/etc/calamares/branding/lumen"
png logo.svg 256 256 "$I/usr/share/lumen-os/logo.png"
png fond.svg 1920 1080 "$I/usr/share/lumen-os/fond.png"
png demarrage.svg 320 250 "$I/usr/share/plymouth/themes/lumen/logo.png"
png point.svg 12 12 "$I/usr/share/plymouth/themes/lumen/point.png"
png logo.svg 128 128 "$I/etc/calamares/branding/lumen/logo.png"
png accueil.svg 320 250 "$I/etc/calamares/branding/lumen/accueil.png"
png splash.svg 800 600 config/bootloaders/grub-pc/splash.png

lb build 2>&1 | tee "$OUT/lumen-os-iso.log"
ISO="$(find . -maxdepth 1 -name '*.iso' | head -1)"
[ -f "$ISO" ] || die "l'image n'a pas été créée (voir $OUT/lumen-os-iso.log)."
mv "$ISO" "$OUT/lumen-os_$ARCH.iso"
(cd "$OUT" && sha256sum "lumen-os_$ARCH.iso" > "lumen-os_$ARCH.iso.sha256")
echo "Image prête : $OUT/lumen-os_$ARCH.iso ($(du -h "$OUT/lumen-os_$ARCH.iso" | cut -f1))"
