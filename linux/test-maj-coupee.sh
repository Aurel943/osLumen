#!/bin/bash
# Coupe vraiment des mises à jour en route, sur une copie jetable du système, avec de petits paquets factices, puis vérifie
# que lumen-maj les termine. Tous les programmes sont tués d'un coup, comme lors d'une coupure ; ce que le disque aurait
# perdu en plus n'est pas imité ici (dpkg écrit lui-même sur le disque avant chaque étape).
#   sudo linux/test-maj-coupee.sh
set -eu
[ "$(id -u)" = 0 ] || { echo "à lancer avec sudo" >&2; exit 1; }
if [ "${1:-}" != --isole ]; then exec unshare -m -n -- "$0" --isole; fi
ICI="$(cd "$(dirname "$0")" && pwd)"; T="$(mktemp -d)"; mount -t tmpfs t "$T"; R="$T/sys"
mkdir "$T/haut" "$T/travail" "$R"
mount -t overlay o -o "lowerdir=/,upperdir=$T/haut,workdir=$T/travail" "$R"
for d in proc dev; do mount --rbind "/$d" "$R/$d"; done
mount -t tmpfs t "$R/run"; mount -t tmpfs t "$R/tmp"; chmod 1777 "$R/tmp"
fin() { cd /; umount -R "$R" 2>/dev/null || umount -R -l "$R"; umount -l "$T"; rmdir "$T"; }
trap fin EXIT
dans() { chroot "$R" "$@"; }

# Dépôt local, seul connu de cette copie : lumen-os et une bibliothèque, en deux versions. Un fichier /tmp/pause-PAQUET-ETAPE
# arrête l'installation à cet endroit, le temps de couper.
D="$R/depot"; mkdir -p "$D"
paquet() { # nom version
  local p="$T/p-$1-$2"; mkdir -p "$p/DEBIAN" "$p/usr/share/$1"
  printf 'Package: %s\nVersion: %s\nArchitecture: all\nMaintainer: essai <essai@example.org>\nDescription: essai\n' "$1" "$2" > "$p/DEBIAN/control"
  echo "$2" > "$p/usr/share/$1/version"
  # Comme le vrai programme : il vérifie le paquet, et refuse une version qui n'est pas plus récente que la sienne.
  if [ "$1" = lumen-os ]; then
    mkdir -p "$p/usr/bin"; chmod 755 "$p/usr/bin"
    printf '#!/bin/sh\n[ "$1" = --verifier-paquet ] && [ "$3" = SIG ] || { echo "signature refusée" >&2; exit 2; }\n[ "$4" -gt %s ] || { echo "pas plus récent" >&2; exit 2; }\n' "$2" > "$p/usr/bin/lumen-os"; chmod 755 "$p/usr/bin/lumen-os"
  fi
  for e in preinst postinst; do
    printf '#!/bin/sh\nwhile [ -e /tmp/pause-%s-%s ]; do touch /tmp/arrete; sleep 0.1; done\n' "$1" "$e" > "$p/DEBIAN/$e"; chmod 755 "$p/DEBIAN/$e"
  done
  dpkg-deb --root-owner-group -b "$p" "$D/$1_$2.deb" >/dev/null
}
depot() { # versions de la bibliothèque proposées par le dépôt
  (cd "$D"; : > Packages; for f in "$@"; do dpkg-deb -f "$f" >> Packages; printf 'Filename: ./%s\nSize: %s\nSHA256: %s\n\n' "$f" "$(stat -c %s "$f")" "$(sha256sum < "$f" | cut -d' ' -f1)" >> Packages; done)
}
for v in 1 2; do paquet lumen-os $v; paquet essai-lib $v; done
rm -rf "$R"/etc/apt/sources.list "$R"/etc/apt/sources.list.d/* "$R"/etc/apt/apt.conf.d/*lumen* "$R"/var/lib/apt/lists/*
echo 'deb [trusted=yes] file:/depot ./' > "$R/etc/apt/sources.list"; echo 'APT::Sandbox::User "root";' > "$R/etc/apt/apt.conf.d/99essai"
cp "${LUMEN_MAJ:-$ICI/lumen-maj}" "$R/maj"; chmod 755 "$R/maj"

n=0; rates=0
ok() { n=$((n + 1)); if "${@:2}"; then echo "ok   $1"; else echo "RATÉ $1"; tail -5 "$R/var/log/lumen-maj.log" "$T/err" 2>/dev/null | sed 's/^/     /'; rates=$((rates + 1)); fi; }
non() { ! "$@"; }
maj() { dans /maj "$@" >"$T/out" 2>"$T/err"; }
version() { [ "$(dans dpkg-query -W -f '${Version} ${db:Status-Status} ${db:Status-Eflag}' "$1")" = "$2 installed ok" ] && [ "$(cat "$R/usr/share/$1/version")" = "$2" ]; }
depart() { rm -f "$R"/var/cache/apt/archives/*.deb "$R"/tmp/pause-* "$R/tmp/arrete"; rm -rf "$R/var/lib/lumen-os/maj"; dans dpkg --force-all -i /depot/lumen-os_1.deb /depot/essai-lib_1.deb >/dev/null 2>&1; dans dpkg --configure -a; version lumen-os 1 && version essai-lib 1; }
SOMME="$(sha256sum < "$D/lumen-os_2.deb" | cut -d' ' -f1)"
# Lance la mise à jour et coupe tout au moment choisi.
coupe() { # paquet étape
  touch "$R/tmp/pause-$1-$2"
  unshare --pid --fork --kill-child chroot "$R" /maj installer /depot/lumen-os_2.deb "$SOMME" SIG >"$T/out" 2>"$T/err" & local q=$!
  local i; for i in $(seq 300); do [ -e "$R/tmp/arrete" ] && break; kill -0 $q 2>/dev/null || break; sleep 0.1; done
  [ -e "$R/tmp/arrete" ] || { cat "$T/err"; return 1; }
  kill -9 $q; wait $q 2>/dev/null || true; rm -f "$R"/tmp/pause-* "$R/tmp/arrete"
}

depot essai-lib_2.deb
ok "départ : versions 1" depart
ok "rien d'interrompu" non maj interrompue
ok "mise à jour complète" maj installer /depot/lumen-os_2.deb "$SOMME" SIG
ok "versions 2 en place" eval 'version lumen-os 2 && version essai-lib 2'
ok "le paquet gardé est parti" test ! -e "$R/var/lib/lumen-os/maj"

for e in "lumen-os preinst" "lumen-os postinst" "essai-lib preinst" "essai-lib postinst"; do
  depart; # shellcheck disable=SC2086
  ok "coupée ($e)" coupe $e
  ok "  reconnue au démarrage" maj interrompue
  # Téléchargé avant la coupure, comme depuis un vrai dépôt (apt ne recopie pas un dépôt local).
  cp "$D/essai-lib_2.deb" "$R/var/cache/apt/archives/essai-lib_2_all.deb"
  maj reparer || true
  ok "  terminée sans Internet" non maj interrompue
  # Lumen OS 2 déjà remis en place par la réparation : l'interface ne propose plus que le système.
  if version lumen-os 2 2>/dev/null; then ok "  la mise à jour suivante passe" maj installer
  else ok "  la mise à jour suivante passe" maj installer /depot/lumen-os_2.deb "$SOMME" SIG; fi
  ok "  versions 2 en place" eval 'version lumen-os 2 && version essai-lib 2'
done
# Sans passer par « reparer » : la personne relance elle-même la mise à jour.
depart; coupe lumen-os preinst
ok "coupée, puis relancée à la main" maj installer /depot/lumen-os_2.deb "$SOMME" SIG
ok "  versions 2 en place" eval 'version lumen-os 2 && version essai-lib 2'

depart
LUMEN_PLACE_MIN=999999999999 maj installer /depot/lumen-os_2.deb "$SOMME" SIG && r=0 || r=$?
ok "disque presque plein : refusée avant de commencer" eval '[ "$r" != 0 ] && grep -q "pas assez de place" "$T/err" && version lumen-os 1 && version essai-lib 1'
maj installer /depot/lumen-os_2.deb "${SOMME%?}0x" SIG && r=0 || r=$?
ok "paquet échangé : refusé" eval '[ "$r" != 0 ] && grep -q "a changé" "$T/err" && version lumen-os 1 && [ ! -e "$R/var/lib/lumen-os/maj" ]'
maj installer /depot/lumen-os_2.deb "$SOMME" FAUX && r=0 || r=$?
ok "signature fausse : refusé, rien ne reste" eval '[ "$r" != 0 ] && grep -q "signature refusée" "$T/err" && version lumen-os 1 && [ ! -e "$R/var/lib/lumen-os/maj" ]'
# Lumen s'arrête pendant la mise à jour : plus personne ne lit la sortie, et le terminal se ferme.
depart; touch "$R/tmp/pause-essai-lib-postinst"
setsid chroot "$R" /maj installer /depot/lumen-os_2.deb "$SOMME" SIG 2>&1 | true & sleep 0.2
for i in $(seq 100); do [ -e "$R/tmp/arrete" ] && break; sleep 0.1; done
pkill -HUP -f '^/bin/sh /maj installer' || true; rm -f "$R"/tmp/pause-*
for i in $(seq 100); do version lumen-os 2 2>/dev/null && [ ! -e "$R/var/lib/lumen-os/maj" ] && break; sleep 0.1; done
ok "Lumen s'arrête en route : la mise à jour va au bout" eval 'version lumen-os 2 && version essai-lib 2'
echo; echo "$n vérifications, $rates ratée(s)"; [ "$rates" = 0 ]
