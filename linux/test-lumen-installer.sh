#!/bin/bash
# Essaie vraiment « lumen-admin installer » (applis .deb venues d'un fichier) avec le vrai apt, dans une copie jetable du
# système : tout ce qui est écrit part dans un disque en mémoire. Rien n'est téléchargé, sauf avec un vrai paquet.
#   sudo linux/test-lumen-installer.sh [vrai-paquet.deb]
set -eu
[ "$(id -u)" = 0 ] || { echo "à lancer avec sudo" >&2; exit 1; }
if [ "${1:-}" != --isole ]; then exec unshare -m -- "$0" --isole "$@"; fi
shift

ICI="$(cd "$(dirname "$0")" && pwd)"; VRAI="${1:+$(realpath "$1")}"
T="$(mktemp -d)"; mount -t tmpfs tmpfs "$T"
mkdir "$T/haut" "$T/travail" "$T/r"
mount -t overlay overlay -o "lowerdir=/,upperdir=$T/haut,workdir=$T/travail" "$T/r"
mount --bind /dev "$T/r/dev"; mount -t proc proc "$T/r/proc"; mount -t tmpfs tmpfs "$T/r/run"; mount -t tmpfs tmpfs "$T/r/tmp"
mkdir "$T/r/tmp/e"; E="$T/r/tmp/e"; cp "$ICI/lumen-admin" "$E/"; [ -z "$VRAI" ] || cp "$VRAI" "$E/vrai.deb"
# Aucune source : apt ne dépend ici ni du réseau ni de la machine.
rm -rf "$T/r/etc/apt/sources.list" "$T/r/etc/apt/sources.list.d"; mkdir "$T/r/etc/apt/sources.list.d"
printf '#!/bin/sh\nexit 101\n' > "$T/r/usr/sbin/policy-rc.d"; chmod 755 "$T/r/usr/sbin/policy-rc.d"

n=0; rates=0
ok() { n=$((n + 1)); if "${@:2}"; then echo "ok   $1"; else echo "RATÉ $1"; cat "$T/err" 2>/dev/null || true; rates=$((rates + 1)); fi; }
non() { ! "$@"; }
R() { chroot "$T/r" "$@"; }
# paquet FICHIER NOM VERSION [lignes de contrôle] : une appli d'essai. POSTINST : script lancé à l'installation.
paquet() {
  local d="$E/src"; rm -rf "$d"; mkdir -p "$d/DEBIAN" "$d/usr/share/applications"
  printf 'Package: %s\nVersion: %s\nArchitecture: %s\nMaintainer: essai <e@exemple.org>\nDescription: essai\n%s' "$2" "$3" "${ARCHI:-all}" "${4:+$4
}" > "$d/DEBIAN/control"
  printf '[Desktop Entry]\nType=Application\nName=Essai\nExec=true\n' > "$d/usr/share/applications/$2.desktop"
  if [ -n "${POSTINST:-}" ]; then printf '#!/bin/sh\n%s\n' "$POSTINST" > "$d/DEBIAN/postinst"; chmod 755 "$d/DEBIAN/postinst"; fi
  R dpkg-deb -b /tmp/e/src "/tmp/e/$1" >/dev/null
}
inst() { local s="${2:-$(sha256sum < "$E/$1" | cut -d' ' -f1)}"; R /tmp/e/lumen-admin installer "/tmp/e/$1" "$s" >"$T/out" 2>"$T/err"; }
refus() { if inst "$2" "${3:-}"; then return 1; fi; grep -q "$1" "$T/err"; }
version() { R dpkg-query -W -f '${db:Status-Status} ${Version}' "$1" 2>/dev/null; }

paquet un.deb lumen-essai 1.0
ok "installer une appli" inst un.deb
ok "installée" test "$(version lumen-essai)" = "installed 1.0"
ok "aucun reste dans /var/tmp" non sh -c "ls -d '$T'/r/var/tmp/lumen-deb.* 2>/dev/null"
ok "réinstaller la même version" inst un.deb
paquet deux.deb lumen-essai 2.0
ok "mettre à jour" inst deux.deb
ok "nouvelle version" test "$(version lumen-essai)" = "installed 2.0"
ok "revenir à une version plus ancienne" inst un.deb
ok "ancienne version" test "$(version lumen-essai)" = "installed 1.0"
cp "$E/un.deb" "$E/Mon Appli (é).DEB"
ok "nom de fichier avec espaces et accents" inst "Mon Appli (é).DEB"

ok "fichier échangé après la vérification" refus 'changé depuis' deux.deb "$(printf %064d 0)"
echo '<html>' > "$E/faux.deb"; ok "fichier qui n’est pas un paquet" refus 'abîmé' faux.deb
ok "chemin refusé" non R /tmp/e/lumen-admin installer /tmp/e/../e/x 0
paquet vital.deb openbox 99; ok "partie de Lumen OS : refus" refus 'partie de Lumen OS' vital.deb
paquet lumen.deb lumen-os 99; ok "Lumen OS lui-même : refus" refus 'partie de Lumen OS' lumen.deb
paquet base.deb coreutils 99; ok "élément du système : refus" refus 'partie du système' base.deb
ok "coreutils intact" non test "$(version coreutils)" = "installed 99"

paquet conflit.deb lumen-conflit 1.0 'Conflicts: lumen-essai'
ok "retirerait une autre appli : refus, et laquelle" refus 'avec : lumen-essai' conflit.deb
ok "l’autre appli est restée" test "$(version lumen-essai)" = "installed 1.0"
paquet manque.deb lumen-manque 1.0 'Depends: lumen-introuvable (>= 3)'
ok "élément introuvable : refus, et lequel" refus 'lumen-introuvable' manque.deb
ARCHI=s390x paquet autre.deb lumen-autre 1.0
ok "autre processeur : refus" non inst autre.deb
ok "rien d’installé" test -z "$(version lumen-autre)$(version lumen-manque)"

POSTINST='exit 1' paquet casse.deb lumen-casse 1.0
ok "installation qui échoue" refus 'rien n’a été gardé' casse.deb
ok "aucune appli à moitié installée" test "$(version lumen-casse)" != "half-configured 1.0"
ok "apt marche encore" sh -c "test -z \"\$(chroot '$T/r' dpkg --audit)\""
ok "et une autre appli s’installe" inst deux.deb

POSTINST='exit 1' paquet trois.deb lumen-essai 3.0
ok "mise à jour qui échoue : le dit" refus 'désinstallez cette appli' trois.deb
ok "désinstaller l’appli" R /tmp/e/lumen-admin desinstaller lumen-essai
ok "partie" non grep -q '^installed' <<<"$(version lumen-essai)"
ok "apt marche encore" sh -c "test -z \"\$(chroot '$T/r' dpkg --audit)\""
if [ -n "$VRAI" ]; then
  # Avec les sources de cette machine : ses dépendances se téléchargent pour de vrai.
  cp -a /etc/apt/sources.list* "$T/r/etc/apt/"
  p="$(R dpkg-deb -f /tmp/e/vrai.deb Package)"
  ok "vrai paquet : $p" inst vrai.deb
  ok "vrai paquet installé : $(version "$p")" grep -q '^installed' <<<"$(version "$p")"
  R dpkg -L "$p" | grep '\.desktop$' || true
  ok "vrai paquet retiré" R /tmp/e/lumen-admin desinstaller "$p"
fi
echo "$((n - rates))/$n"; [ "$rates" = 0 ]
