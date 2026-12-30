#!/bin/bash
# Essaie vraiment « lumen-exe » : installe la prise en charge des .exe sur un processeur ARM, puis de vrais programmes Intel,
# 64 et 32 bits. À lancer en administrateur dans un conteneur Debian 13 arm64 jetable (télécharge 500 Mo).
set -eu
[ "$(id -u)" = 0 ] && [ "$(dpkg --print-architecture)" = arm64 ] || { echo "Debian 13 arm64, en administrateur" >&2; exit 1; }
ICI="$(cd "$(dirname "$0")" && pwd)"; export DEBIAN_FRONTEND=noninteractive
echo 'APT::Install-Recommends "false";' > /etc/apt/apt.conf.d/99essai
apt-get update -q >/dev/null; apt-get install -y -q curl ca-certificates xvfb openbox procps wmctrl imagemagick fonts-dejavu-core >/dev/null
n=0; rates=0
ok() { n=$((n + 1)); if "${@:2}" >/tmp/sortie.txt 2>&1; then echo "ok   $1"; else echo "RATÉ $1"; tail -15 /tmp/sortie.txt; rates=$((rates + 1)); fi; }
non() { ! "$@"; }
X="$ICI/lumen-exe"

ok "place insuffisante : refus" sh -c "LUMEN_PLACE_MIN=99999999999 '$X' installer 2>&1 | grep 'pas assez de place'"
sed 's/^EMPREINTE=.*/EMPREINTE=0/' "$X" > /tmp/faux; chmod 755 /tmp/faux
ok "fichier modifié : refus" sh -c "/tmp/faux installer 2>&1 | grep 'abîmé ou modifié'"
ok "rien d’installé" non command -v wine
ok "maj sans rien d’installé : sans effet" "$X" maj
ok "rien d’installé non plus" non command -v wine
ok "installer" "$X" installer
ok "wine présent" command -v wine
ok "aucun reste de téléchargement" sh -c '! ls -d /var/tmp/lumen-exe.* 2>/dev/null'
ok "apt marche encore" sh -c 'test -z "$(dpkg --audit)" && apt-get check'

useradd -m essai
for f in 7z2501-x64.exe 7z2501.exe; do curl -fsSL --retry 5 --retry-all-errors -o "/home/essai/$f" "https://www.7-zip.org/a/$f"; done
chown essai /home/essai/*.exe
P="runuser -u essai -- env -i HOME=/home/essai USER=essai PATH=/usr/bin:/bin LANG=C.UTF-8 WINEDEBUG=-all XDG_CURRENT_DESKTOP=Lumen DISPLAY=:9"
(Xvfb :9 -screen 0 1280x800x24 >/dev/null 2>&1 &); sleep 2
C="/home/essai/.wine/drive_c"
ok "premier démarrage, sans question (.NET compris)" $P timeout 300 wineboot -i
$P wineserver -w
ok ".NET installé" sh -c "ls $C/windows/mono/mono-2.0/bin/libmono-2.0-arm64.dll $C/windows/mono/mono-2.0/bin/libmono-2.0-x86.dll"
ok "installateur 64 bits" $P timeout 120 wine start /wait /unix /home/essai/7z2501-x64.exe /S
ok "installateur 32 bits" $P timeout 120 wine start /wait /unix /home/essai/7z2501.exe /S
sleep 3
ok "raccourci dans le menu" sh -c "find /home/essai/.local/share/applications -name '7-Zip File Manager.desktop' | grep ."
head -c 3000000 /dev/urandom > /home/essai/a.bin; chown essai /home/essai/a.bin
for d in "Program Files" "Program Files (x86)"; do
  rm -rf /home/essai/a.7z /home/essai/sorti
  ok "$d : compresser" $P timeout 120 wine "$C/$d/7-Zip/7z.exe" a 'Z:\home\essai\a.7z' 'Z:\home\essai\a.bin'
  ok "$d : extraire" $P timeout 120 wine "$C/$d/7-Zip/7z.exe" x 'Z:\home\essai\a.7z' '-oZ:\home\essai\sorti'
  ok "$d : même contenu" cmp /home/essai/a.bin /home/essai/sorti/a.bin
done
$P wineserver -k || true
ok "maj : déjà à jour" "$X" maj
ok "retirer" "$X" retirer
ok "wine parti" sh -c '! test -e /usr/bin/wine && ! test -e /usr/share/wine/mono'
ok "les programmes restent" test -f "$C/Program Files/7-Zip/7z.exe"
echo "$((n - rates))/$n"; [ "$rates" = 0 ]
