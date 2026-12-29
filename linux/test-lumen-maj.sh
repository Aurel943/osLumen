#!/bin/bash
# Essaie lumen-maj sans rien installer : apt, dpkg --configure et flatpak sont remplacés par des témoins.
#   linux/test-lumen-maj.sh
# La vérification de la signature elle-même (lumen-os --verifier-paquet) est essayée par les tests Rust (maj_cmd.rs).
set -eu
ICI="$(cd "$(dirname "$0")" && pwd)"
T="$(mktemp -d)"; trap 'rm -rf "$T"' EXIT
mkdir "$T/bin" "$T/tmp"; export TMPDIR="$T/tmp"
faux() { printf '#!/bin/sh\n%s\n' "$2" > "$T/bin/$1"; chmod 755 "$T/bin/$1"; }
faux apt-get "echo \"apt-get \$*\" >> $T/appels"
faux flatpak 'exit 0'
faux dpkg 'exit 0'
faux dpkg-query "cat $T/etat 2>/dev/null || true"
# Vérificateur : note ce qu'on lui demande et l'état de la copie à ce moment-là, puis répond comme prévu par l'essai.
faux lumen-os "echo \"\$1 \$3 \$4 \$(stat -c %a \"\$(dirname \"\$2\")\")\" >> $T/verifs; echo contrôle >&2; exit \$(cat $T/reponse)"
sed -e "s|^PATH=.*|PATH=$T/bin:/usr/sbin:/usr/bin:/sbin:/bin|" -e "s|/usr/bin/lumen-os |$T/bin/lumen-os |" -e 's|/usr/libexec/lumen-os/|/inexistant/|' "$ICI/lumen-maj" > "$T/lumen-maj"
export LUMEN_COMPLEMENTS="$T/complements" LUMEN_GARDE="$T/garde" LUMEN_JOURNAL="$T/journal" LUMEN_PLACE_MIN=0 LUMEN_INHIBE=1

n=0; rates=0
ok() { n=$((n + 1)); if "${@:2}"; then echo "ok   $1"; else echo "RATÉ $1"; rates=$((rates + 1)); fi; }
maj() { : > "$T/appels"; : > "$T/verifs"; sh "$T/lumen-maj" "$@" >"$T/out" 2>"$T/err"; }
# Refusé : rien n'est installé, et le paquet ne reste pas là où « reparer » pourrait le prendre.
refus() { local texte="$1"; shift; if maj "$@"; then return 1; fi; grep -q "$texte" "$T/err" && ! [ -s "$T/appels" ] && ! [ -e "$T/garde" ]; }
paquet() { mkdir -p "$T/p/DEBIAN"; printf 'Package: %s\nVersion: 1.1.60\nArchitecture: all\nMaintainer: x\nDescription: essai\n' "$2" > "$T/p/DEBIAN/control"; dpkg-deb -b "$T/p" "$1" >/dev/null; }
D="$T/a.deb"; paquet "$D" lumen-os; paquet "$T/b.deb" autre
E="$(sha256sum < "$D" | cut -d' ' -f1)"

echo 0 > "$T/reponse"
ok "chemin relatif refusé" refus "chemin" installer a.deb "$E" SIG
ok "empreinte différente refusée" refus "a changé" installer "$D" 0000 SIG
ok "autre paquet refusé" refus "pas Lumen OS" installer "$T/b.deb" "$(sha256sum < "$T/b.deb" | cut -d' ' -f1)" SIG
ok "sans signature, refusé" refus "signature" installer "$D" "$E"
ok "paquet vérifié installé" maj installer "$D" "$E" SIG
ok "  par apt" grep -q "install .*lumen-os.deb" "$T/appels"
ok "  vérifié avec sa signature et sa version, copie encore privée" grep -qx -- "--verifier-paquet SIG 1.1.60 700" "$T/verifs"
echo 2 > "$T/reponse"
ok "vérification échouée : rien n'est installé" refus "contrôle" installer "$D" "$E" SIG
# Un paquet déjà vérifié attend une réparation : un refus ne doit ni le retirer, ni le remplacer.
mkdir -p "$T/garde"; echo ancien > "$T/garde/lumen-os.deb"
echo "half-installed ok" > "$T/etat"
if maj installer "$D" "$E" SIG; then r=0; else r=1; fi
ok "refusé : le paquet qui sert à réparer reste" test "$r $(cat "$T/garde/lumen-os.deb") $(ls "$T/garde")" = "1 ancien lumen-os.deb"
rm -rf "$T/garde" "$T/etat"
ok "système seul mis à jour sans paquet" maj installer
ok "  sans rien vérifier" test ! -s "$T/verifs"
ok "aucune copie oubliée" test -z "$(find "$T/tmp" "$T/garde" -mindepth 1 2>/dev/null)"
echo "$n essais, $rates ratés"; [ "$rates" = 0 ]
