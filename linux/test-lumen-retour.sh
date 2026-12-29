#!/bin/bash
# Essaie vraiment lumen-retour sur un petit système factice, dans une image Btrfs.
#   sudo linux/test-lumen-retour.sh
set -eu
[ "$(id -u)" = 0 ] || { echo "à lancer avec sudo" >&2; exit 1; }
grep -qw btrfs /proc/filesystems || modprobe btrfs 2>/dev/null || { echo "Btrfs absent de ce noyau : essai impossible" >&2; exit 1; }
if [ "${1:-}" != --isole ]; then exec unshare -m -- "$0" --isole; fi
ICI="$(cd "$(dirname "$0")" && pwd)"; T="$(mktemp -d)"
truncate -s 5G "$T/disque"; mkfs.btrfs -q "$T/disque"; L="$(losetup -f --show "$T/disque")"
mkdir "$T/haut" "$T/sys"; mount -o subvolid=5 "$L" "$T/haut"
fin() { cd /; umount -R "$T/sys" 2>/dev/null; umount "$T/haut" 2>/dev/null; losetup -d "$L"; rm -rf "$T"; }
trap fin EXIT
btrfs -q subvolume create "$T/haut/@"; btrfs -q subvolume create "$T/haut/@home"
S="$T/haut/@"
mkdir -p "$S"/{boot/grub/i386-pc,etc,var/lib/dpkg,home,proc,run,dev,usr,bin,sbin,lib,lib64,tmp,x}
echo v1 > "$S/etc/etat"; echo modules1 > "$S/boot/grub/i386-pc/normal.mod"; touch "$S/boot/vmlinuz-6.1" "$S/boot/initrd.img-6.1" "$S/boot/vmlinuz-6.10" "$S/boot/initrd.img-6.10"
printf 'Package: autre\nVersion: 9\n\nPackage: lumen-os\nStatus: install ok installed\nVersion: 1.1.60\n\n' > "$S/var/lib/dpkg/status"

# « Démarre » sur un sous-volume : racine Btrfs, programmes de la machine.
demarre() {
  umount -R "$T/sys" 2>/dev/null || true
  mount -o "subvol=$1" "$L" "$T/sys"; mount -o subvol=@home "$L" "$T/sys/home"
  for d in usr proc dev; do mount --rbind "/$d" "$T/sys/$d"; done
  for d in bin sbin lib lib64; do [ -d "/$d" ] && mount --bind "/$d" "$T/sys/$d"; done
  mount -t tmpfs t "$T/sys/run"; mkdir -p "$T/sys/run/systemd/system"
  mount -t tmpfs t "$T/sys/tmp"; cp "${LUMEN_RETOUR:-$ICI/lumen-retour}" "$T/sys/tmp/r"
  echo "BOOT_IMAGE=/@/boot/vmlinuz-6.10 root=UUID=abc ro rootflags=subvol=@ quiet splash mitigations=auto" > "$T/sys/run/ligne"
  mount --bind "$T/sys/run/ligne" "$T/sys/proc/cmdline"
}
r() { chroot "$T/sys" /tmp/r "$@" 2>"$T/err"; }
n=0; rates=0
ok() { n=$((n + 1)); if "${@:2}"; then echo "ok   $1"; else echo "RATÉ $1"; cat "$T/err"; rates=$((rates + 1)); fi; }
non() { ! "$@"; }
refus() { local t="$1"; shift; if r "$@"; then return 1; fi; grep -q "$t" "$T/err"; }
premiere() { cut -d'|' -f1 "$T/sys/var/lib/lumen-os/retours" | "$@"; }
nb() { find "$T/haut" -maxdepth 1 -name '@retour-*' | wc -l; }

demarre @
ok "possible sur Btrfs" r possible
ok "première copie" r creer "Avant l'essai : é"
A="$(premiere head -1)"
ok "liste pour l'interface" grep -qx "$A|1.1.60|Avant l'essai : é" "$T/sys/var/lib/lumen-os/retours"
M="$T/sys/boot/grub/lumen-retour.cfg"
ok "menu : noyau le plus récent de la copie" grep -q "linux /@retour-$A/boot/vmlinuz-6.10 " "$M"
ok "menu : racine de la copie" grep -q "root=UUID=abc mitigations=auto  *rootflags=subvol=@retour-$A ro$" "$M"
ok "menu : ancien sous-volume retiré" non grep -q "subvol=@ \|BOOT_IMAGE\|quiet" "$M"
if command -v grub-script-check >/dev/null; then ok "menu lisible par GRUB" grub-script-check "$M"; fi
ok "auto : pas deux copies de suite" r auto
ok "toujours une seule" test "$(nb)" = 1
for m in '' 'a|b' "$(printf 'a\nb')"; do ok "motif refusé" refus 'motif' creer "$m"; done
for i in '' ../@ '@home' 20200101-000000 '*'; do ok "copie refusée « $i »" refus 'copie inconnue' restaurer "$i"; done

echo v2 > "$T/sys/etc/etat"; echo modules2 > "$T/sys/boot/grub/i386-pc/normal.mod"; echo perso > "$T/sys/home/doc"
btrfs -q subvolume create "$T/haut/@nouveau"  # reste d'un retour interrompu
ok "retour demandé" r restaurer "$A"
demarre @
ok "système d'avant" grep -qx v1 "$T/sys/etc/etat"
ok "fichiers personnels intacts" grep -qx perso "$T/sys/home/doc"
ok "modules du chargeur gardés" grep -qx modules2 "$T/sys/boot/grub/i386-pc/normal.mod"
B="$(premiere head -1)"
ok "état écarté encore là" grep -q "^$B|1.1.60|Avant le retour en arrière$" "$T/sys/var/lib/lumen-os/retours"
ok "garder refusé hors d'une copie" refus 'pas démarré sur une copie' garder

demarre "@retour-$B"
ok "copie ouverte par le menu" grep -qx v2 "$T/sys/etc/etat"
ok "restaurer refusé depuis une copie" refus 'démarré sur une copie' restaurer "$A"
ok "copie en cours protégée" refus 'démarré sur cette copie' supprimer "$B"
ok "garder la copie" r garder
ok "elle est devenue le système" test "$(findmnt -no FSROOT "$T/sys")" = /@
demarre @
ok "système gardé" grep -qx v2 "$T/sys/etc/etat"

# Coupé juste après chaque déplacement de sous-volume : il reste toujours un système à démarrer, et on peut recommencer.
# Avec un « mv » trop ancien pour échanger d'un seul geste (avant coreutils 9.5), l'essai n'a pas de sens.
if mv --help | grep -q -- --exchange; then
  C="$(premiere head -1)"
  for k in 1 2 3; do
    sed "s|^set -eu|&\nmv() { command mv \"\$@\" \|\| return; case \"\$*\" in *@*) K=\$((\${K:-0} + 1)); [ \$K != $k ] \|\| { sync; kill -9 \$\$; } ;; esac; }|" "$T/sys/tmp/r" > "$T/sys/tmp/coupe"; chmod 755 "$T/sys/tmp/coupe"
    chroot "$T/sys" /tmp/coupe restaurer "$C" >/dev/null 2>&1 || true
    ok "retour coupé après le geste $k : un système à démarrer" test -s "$T/haut/@/etc/etat"
    umount "$T"/sys/run/lumen-retour.* 2>/dev/null || true
    demarre @
    ok "  et le retour marche ensuite" r restaurer "$C"
    demarre @
    ok "  système lisible" test -s "$T/sys/etc/etat"
  done
else echo "« mv --exchange » absent ici : coupure pendant l'échange pas essayée"; fi

btrfs -q subvolume create "$T/sys/x/interne"
for i in 1 2 3 4 5 6; do r creer "copie $i"; done
ok "cinq copies au plus" test "$(nb)" = 5
ok "la plus récente en premier" test "$(head -1 "$T/sys/var/lib/lumen-os/retours" | cut -d'|' -f3)" = "copie 6"
ok "supprimer" r supprimer "$(premiere tail -1)"
ok "il en reste quatre" test "$(nb)" = 4
fallocate -l 3G "$T/sys/gros"
derniere="$(premiere head -1)"
ok "place insuffisante" refus 'pas assez de place' creer "trop"
ok "la plus récente est gardée" test "$(nb) $(premiere head -1)" = "1 $derniere"
ok "rien de monté à la fin" non grep -q lumen-retour. /proc/mounts
rm -rf "$T/sys/run/systemd"
ok "auto sans effet hors d'un système en marche" r auto
ok "impossible annoncé" refus 'pas possible' creer x
echo; echo "$n vérifications, $rates ratée(s)"; [ "$rates" = 0 ]
