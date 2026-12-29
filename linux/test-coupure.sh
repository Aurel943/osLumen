#!/bin/bash
# Coupure de courant et disque plein, sur de vrais systèmes de fichiers dans des images (Btrfs, ext4, clé FAT et exFAT).
# La coupure est imitée en copiant l'image du disque telle qu'elle est à cet instant, sans rien vider avant : ce que Linux
# n'avait pas encore écrit est perdu, comme pour de vrai. Un disque qui ment sur ses propres écritures n'est pas imité.
#   sudo linux/test-coupure.sh PROGRAMME     (programme d'essai compilé par « cargo test --lib --no-run »)
set -eu
[ "$(id -u)" = 0 ] || { echo "à lancer avec sudo" >&2; exit 1; }
[ -x "${1:-}" ] || { echo "usage : $0 PROGRAMME" >&2; exit 64; }
P="$(realpath "$1")"; ICI="$(cd "$(dirname "$0")" && pwd)"
if [ "${2:-}" != --isole ]; then exec unshare -m -- "$0" "$P" --isole; fi
# Les images sont posées sur un Btrfs : « cp --reflink » les photographie d'un seul coup, même pendant une écriture.
S="$(mktemp -d)"; if [ -w /dev/shm ]; then H="$(mktemp /dev/shm/coupure.XXXXXX)"; else H="$(mktemp)"; fi
truncate -s 3G "$H"; mkfs.btrfs -q "$H"; mount -o loop,discard "$H" "$S"; T="$S/t"; mkdir "$T"
export MAISON="$T/maison" CLE="$T/cle" DIT="$T/dit" COUPER="$T/couper"
mkdir "$MAISON" "$CLE"
# La clé d'abord : si l'original en est parti, l'arrivée devait déjà être sûre.
printf '#!/bin/sh\ncp --reflink=always "%s/cle.img" "%s/cle.coupee"; cp --reflink=always "%s/maison.img" "%s/maison.coupee"\n' "$T" "$T" "$T" "$T" > "$COUPER"; chmod 755 "$COUPER"
debrancher() { for d in "$MAISON" "$CLE"; do while mountpoint -q "$d"; do umount "$d" || { sleep 0.2; umount -l "$d"; }; done; done; }
trap 'cd /; umount "$T/x" 2>/dev/null || true; debrancher; umount -l "$S"; rmdir "$S"; rm -f "$H"' EXIT
n=0; rates=0
ok() { n=$((n + 1)); if "${@:2}"; then echo "ok   $1"; else echo "RATÉ $1"; grep -A2 panicked "$T/sortie" 2>/dev/null | cut -c1-300 | sed 's/^/     /' || true; rates=$((rates + 1)); fi; }
geste() { GESTE="$1" "$P" --ignored --exact essai_coupure::geste --nocapture > "$T/sortie" 2>&1; }
gros() { head -c "$2" /dev/zero | tr '\0' "$3" > "$1"; }
monter() {
  mount -o loop "$T/maison.img" "$MAISON"
  if [ "$(blkid -o value -s TYPE "$T/cle.img")" = vfat ]; then mount -o loop,utf8 "$T/cle.img" "$CLE"; else mount -o loop "$T/cle.img" "$CLE"; fi
}
disques() { # maison clé [taille de la maison]
  debrancher; rm -f "$T"/*.img "$T"/*.coupee "$DIT"
  truncate -s "${3:-2G}" "$T/maison.img"; truncate -s 100M "$T/cle.img"
  case "$1" in btrfs) mkfs.btrfs -q "$T/maison.img" ;; ext4) mkfs.ext4 -q -m 0 "$T/maison.img" ;; esac
  case "$2" in vfat) mkfs.vfat "$T/cle.img" >/dev/null ;; exfat) mkfs.exfat -q "$T/cle.img" >/dev/null ;; ext4) mkfs.ext4 -q "$T/cle.img" ;; esac
  monter
  mkdir -p "$MAISON/Documents/Vacances/été" "$CLE/Photos/sous"
  for d in "$MAISON/Documents/Vacances" "$CLE/Photos"; do gros "$d/a.jpg" 6000000 a; gros "$d/b.jpg" 200000 b; done
  gros "$MAISON/Documents/Vacances/été/c.jpg" 50000 c; gros "$CLE/Photos/sous/c.jpg" 50000 c
  sync -f "$MAISON"; sync -f "$CLE"
}
rallumer() { debrancher; for x in maison cle; do mv "$T/$x.coupee" "$T/$x.img"; done; monter; }
plein() { cmp -s "$1" <(head -c "$2" /dev/zero | tr '\0' "$3"); }
entier() { [ -d "$1" ] && plein "$1/a.jpg" 6000000 a && plein "$1/b.jpg" 200000 b && plein "$(find "$1" -name c.jpg)" 50000 c; } 2>/dev/null
un_des_deux() { entier "$1" || entier "$2"; }
non() { ! "$@"; }

# Clé : FAT et exFAT si ce noyau les connaît, sinon ext4.
connu() { modprobe "$1" 2>/dev/null || true; grep -qw "$1" /proc/filesystems && command -v "mkfs.$1" >/dev/null; }
cles=""; for c in vfat exfat; do if connu "$c"; then cles="$cles $c"; else echo "$c absent d'ici : pas essayé"; fi; done
cles="${cles:-ext4}"; cle="${cles##* }"

for f in ${SYSTEMES:-btrfs ext4}; do
  echo "== $f"
  for c in $cles; do
    disques "$f" "$c"
    geste deplacer-vers-maison; rallumer
    ok "$f, $c : déplacer de la clé vers l'ordinateur ne perd rien" un_des_deux "$MAISON/Documents/Photos" "$CLE/Photos"
    disques "$f" "$c"
    geste deplacer-vers-cle; rallumer
    ok "$f, $c : déplacer vers la clé ne perd rien" un_des_deux "$CLE/Vacances" "$MAISON/Documents/Vacances"
    ok "$f, $c : une fois « terminé », le dossier est sur la clé" entier "$CLE/Vacances"
    disques "$f" "$c"
    geste copier-vers-cle; rallumer
    ok "$f, $c : copie terminée, clé débranchée : elle y est" entier "$CLE/Vacances"
    disques "$f" "$c"
    geste sauvegarder; rallumer
    ok "$f, $c : sauvegarde terminée, clé débranchée : elle y est, entière" unzip -tqq "$CLE/Sauvegardes/Sauvegarde 1.zip"
  done

  disques "$f" "$cle"
  mal=0
  for i in $(seq "${COUPURES:-12}"); do
    rm -f "$T/maison.coupee" "$T/cle.coupee"
    rm -f "$DIT"; GESTE=ecrire-sans-arret "$P" --ignored --exact essai_coupure::geste >/dev/null 2>&1 & q=$!
    until [ -s "$DIT" ]; do sleep 0.02; done; sleep "0.0$((RANDOM % 10))"
    dit="$(cat "$DIT")"; "$COUPER"; kill -9 $q; wait $q 2>/dev/null || true
    mkdir -p "$T/x"; mount -o loop "$T/maison.coupee" "$T/x"
    l="$T/x/Documents/lettre.txt"; v="$(head -1 "$l" 2>/dev/null || echo 0)"
    if [ "$(sort -u "$l" 2>/dev/null | wc -l)" != 1 ] || [ "$(wc -l < "$l")" != 20000 ] || [ "$v" -lt "${dit:-1}" ]; then mal=$((mal + 1)); echo "     coupure $i : état $v, annoncé $dit"; fi
    umount "$T/x"
  done
  ok "$f : document enregistré sans arrêt, toujours entier et à jour" test "$mal" = 0

  disques "$f" "$cle"
  geste coffre; rallumer
  ok "$f : les mots de passe gardés y sont tous" geste coffre-relire
  # Lumen ne garde de versions que s'il reste plus de 1 Go : d'où la taille de ce disque.
  disques "$f" "$cle"
  geste versions; rallumer
  ok "$f : chaque version annoncée se relit" geste versions-relire

  # Disque plein
  disques "$f" "$cle" 120M
  geste coffre
  echo précieux > "$MAISON/Documents/lettre.txt"; echo double > "$MAISON/Documents/double.txt"; ln "$MAISON/Documents/double.txt" "$MAISON/Documents/autre-nom.txt"
  sync -f "$MAISON"; dd if=/dev/zero of="$MAISON/bouchon" bs=1M 2>/dev/null || true; sync -f "$MAISON"; cat /dev/zero >> "$MAISON/bouchon" 2>/dev/null || true; sync -f "$MAISON"
  ok "$f plein : enregistrer échoue" geste plein-ecrire; grep ' : ' "$T/sortie" | sed 's/^/     /' || true
  ok "$f plein : l'ancien document est intact" grep -qx précieux "$MAISON/Documents/lettre.txt"
  ok "$f plein : celui qui a deux noms aussi" grep -qx double "$MAISON/Documents/autre-nom.txt"
  ok "$f plein : déplacer échoue" geste plein-copier
  ok "$f plein : l'original reste sur la clé" entier "$CLE/Photos"
  ok "$f plein : sauvegarder échoue" geste plein-sauvegarder
  ok "$f plein : rien d'incomplet ne reste" test -z "$(find "$MAISON" -name '.lumen-*' -o -name '*.partiel' -o -name '*.zip')"
  geste plein-coffre || true; grep -E '^(Ok|Err)' "$T/sortie" | cut -c1-150 | sed 's/^/     coffre : /' || true
  ok "$f plein : les mots de passe déjà gardés se relisent" geste coffre-relire
  HOME="$MAISON" XDG_DATA_HOME="$MAISON/.local/share" geste plein-jeter || true; grep -E '^(Ok|Err)' "$T/sortie" | cut -c1-250 | sed 's/^/     corbeille : /' || true
  ok "$f plein : jeter un dossier ne perd rien" un_des_deux "$MAISON/Documents/Vacances" "$MAISON/.local/share/Trash/files/Vacances"

  # Ouvrir la session quand tout est plein : la réserve rend de la place (LightDM lui-même n'est pas lancé ici).
  disques "$f" "$cle" 600M
  fallocate -l 300M "$MAISON/.lumen-reserve"
  dd if=/dev/zero of="$MAISON/bouchon" bs=1M 2>/dev/null || true; sync -f "$MAISON"; cat /dev/zero >> "$MAISON/bouchon" 2>/dev/null || true; sync -f "$MAISON"
  ok "$f plein : plus rien ne s'écrit" non eval 'head -c 5000000 /dev/zero > "$MAISON/essai" 2>/dev/null'; rm -f "$MAISON/essai"
  HOME="$MAISON" LUMEN_MAISONS="$MAISON" "$ICI/lumen-place" connexion 2>/dev/null
  ok "$f plein : la réserve rend de quoi ouvrir la session" eval 'head -c 100000000 /dev/zero > "$MAISON/essai"'
done
echo; echo "$n vérifications, $rates ratée(s)"; [ "$rates" = 0 ]
