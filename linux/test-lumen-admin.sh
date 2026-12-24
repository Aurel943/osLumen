#!/bin/bash
# Essaie vraiment lumen-admin, sans toucher à la machine : copies de /etc et /var, /home vide et réseau à part.
#   sudo linux/test-lumen-admin.sh
set -eu
[ "$(id -u)" = 0 ] || { echo "à lancer avec sudo" >&2; exit 1; }
if [ "${1:-}" != --isole ]; then exec unshare -m -n -- "$0" --isole; fi

ICI="$(cd "$(dirname "$0")" && pwd)"; A="$ICI/lumen-admin"
T="$(mktemp -d)"; mount -t tmpfs tmpfs "$T"
cp -a /etc "$T/etc"; mkdir "$T/home" "$T/run" "$T/bin" "$T/mail"; cp "$A" "$ICI/lumen-telephone" "$T/"; A="$T/lumen-admin"
mount --bind "$T/etc" /etc; mount --bind "$T/home" /home; mount --bind "$T/run" /run
mkdir -p /etc/lightdm/lightdm.conf.d
# Programmes qui agiraient sur la vraie machine : remplacés par des témoins.
faux() { printf '#!/bin/sh\n%s\n' "$2" > "$T/bin/$1"; chmod 755 "$T/bin/$1"; mount --bind "$T/bin/$1" "$(readlink -f "$(command -v "$1")")"; }
faux systemctl 'echo "systemctl $*" >> '"$T"'/appels; case "$1" in show) echo loaded ;; esac'
faux hostnamectl 'echo "hostnamectl $*" >> '"$T"'/appels'
faux apt-get 'echo "apt-get $*" >> '"$T"'/appels; case "$*" in "-s autoremove"|"-s remove "*) cat '"$T"'/simul ;; esac'
# Un paquet qui contient une appli, sur cette machine.
PAQUET="$(dpkg -S '/usr/share/applications/*.desktop' 2>/dev/null | grep -v '^diversion' | head -1 | cut -d: -f1)"
[ -n "$PAQUET" ] || { echo "aucune appli installée pour l'essai" >&2; exit 1; }
: > "$T/simul"; : > "$T/appels"

n=0; rates=0
ok() { n=$((n + 1)); if "${@:2}"; then echo "ok   $1"; else echo "RATÉ $1"; rates=$((rates + 1)); fi; }
non() { ! "$@"; }
adm() { "$A" "$@" >"$T/out" 2>"$T/err"; }
mdp() { local p="$1"; shift; printf '%s\n' "$p" | "$A" "$@" >"$T/out" 2>"$T/err"; }
refus() { local texte="$1"; shift; if adm "$@"; then return 1; fi; grep -q "$texte" "$T/err" || { cat "$T/err"; return 1; }; }
dans() { id -nG "$1" | tr ' ' '\n' | grep -qx "$2"; }
# Sur cette copie, seuls les comptes d'essai comptent comme personnes.
awk -F: '$3 >= 1000 && $3 < 60000 { print $1 }' /etc/passwd | while read -r u; do sed -i "/^$u:/d" /etc/passwd /etc/shadow /etc/group /etc/gshadow; gpasswd -d "$u" sudo >/dev/null 2>&1 || true; done

ok "premier compte, administrateur" mdp 'Secret: é $x 1' compte-ajouter ada admin 'Ada Lovelace'
ok "groupes et dossier privé" test "$(stat -c '%U %a' /home/ada)" = "ada 700"
ok "elle est administratrice" dans ada sudo
ok "nom complet accentué" mdp motdepasse compte-ajouter zoe standard 'Zoé Été'
ok "nom enregistré" grep -q 'Zoé Été' /etc/passwd
ok "compte standard" non dans zoe sudo
ok "mot de passe trop court" non mdp court compte-ajouter bob standard Bob
ok "pas de compte à moitié créé" non id bob
ok "identifiant déjà pris" non mdp motdepasse compte-ajouter ada standard Ada
for l in root Ada 'a b' '-x' '../x' 'a:b' ''; do ok "identifiant refusé « $l »" non mdp motdepasse compte-ajouter "$l" standard X; done
ok "saut de ligne dans l'identifiant" non mdp motdepasse compte-ajouter "$(printf 'bob\nx')" standard X
ok "nom piégé" non mdp motdepasse compte-ajouter bob standard 'x:0:0'
ok "saut de ligne dans le nom" non mdp motdepasse compte-ajouter bob standard "$(printf 'x\ny')"

verifie() { python3 - "$1" "$2" <<'PY'
import ctypes, sys
c = ctypes.CDLL('libcrypt.so.1'); c.crypt.restype = ctypes.c_char_p
h = next(l.split(':')[1] for l in open('/etc/shadow') if l.startswith(sys.argv[1] + ':')).encode()
sys.exit(c.crypt(sys.argv[2].encode(), h) != h)
PY
}
ok "mot de passe avec caractères spéciaux" verifie ada 'Secret: é $x 1'
ok "changer un mot de passe" mdp nouveau-mdp mot-de-passe zoe
ok "nouveau mot de passe en place" verifie zoe nouveau-mdp
ok "pas celui de root" non mdp nouveau-mdp mot-de-passe root

ok "dernier administrateur gardé (droits)" refus 'dernier administrateur' compte-admin ada non
ok "dernier administrateur gardé (compte)" refus 'dernier administrateur' compte-supprimer ada garder
ok "nommer un administrateur" adm compte-admin zoe oui
usermod -L zoe
ok "un compte verrouillé ne compte pas" refus 'dernier administrateur' compte-admin ada non
usermod -U zoe
ok "retirer des droits" adm compte-admin ada non
ok "droits retirés" non dans ada sudo

printf '[Seat:*]\nautologin-user=ada\nautologin-user-timeout=0\n' > /etc/lightdm/lightdm.conf
ok "connexion automatique" adm connexion-auto zoe
ok "ancien réglage neutralisé" grep -qx '#autologin-user=ada' /etc/lightdm/lightdm.conf
ok "délai laissé en place" grep -qx 'autologin-user-timeout=0' /etc/lightdm/lightdm.conf
ok "nouveau réglage" grep -qx 'autologin-user=zoe' /etc/lightdm/lightdm.conf.d/60-lumen-connexion.conf
ok "sans connexion automatique" adm connexion-auto -
ok "réglage retiré" non grep -rq '^autologin-user=' /etc/lightdm
adm connexion-auto ada

touch /home/ada/lettre
ok "pas son propre compte" env PKEXEC_UID="$(id -u ada)" bash -c "! '$A' compte-supprimer ada garder 2>/dev/null"
ok "supprimer en gardant les fichiers" adm compte-supprimer ada garder
ok "fichiers rangés" test -f "$(cat "$T/out")/lettre"
ok "rangement réservé à root" test "$(stat -c '%U %a' /home/comptes-supprimes)" = "root 700"
ok "connexion automatique retirée avec le compte" non grep -rq '^autologin-user=' /etc/lightdm
mdp motdepasse compte-ajouter bob standard Bob
setpriv --reuid=bob --clear-groups sleep 30 & sleep .3
ok "session ouverte : refus" refus 'session ouverte' compte-supprimer bob effacer
kill $! 2>/dev/null; wait 2>/dev/null || true
ok "supprimer avec les fichiers" adm compte-supprimer bob effacer
ok "dossier effacé" test ! -e /home/bob
ok "compte technique refusé" refus 'introuvable' compte-supprimer daemon effacer

ok "nom de l'ordinateur" adm nom Salon-2
ok "nom dans hosts" grep -qP '^127\.0\.1\.1\tSalon-2$' /etc/hosts
ok "un seul nom dans hosts" test "$(grep -c '^127\.0\.1\.1' /etc/hosts)" = 1
for x in '-a' 'a b' 'é' 'a/b' "$(printf 'a%.0s' $(seq 64))"; do ok "nom refusé « ${x:0:8} »" refus 'nom refusé' nom "$x"; done

if command -v ufw >/dev/null; then
  ok "ouvrir un port" adm pare-feu autoriser 8080/tcp
  ok "port listé" grep -qx 'ufw allow 8080/tcp' "$T/out"
  ok "ouvrir une plage" adm pare-feu autoriser 6000:6010/udp
  ok "retirer un port" adm pare-feu retirer 8080/tcp
  ok "port retiré" non grep -q 8080 "$T/out"
  for x in 0/tcp 70000/tcp 22 '22/tcp; id' 90:80/tcp '-x'; do ok "port refusé « $x »" refus 'port refusé' pare-feu autoriser "$x"; done
else echo "ufw absent : pare-feu non essayé"; fi

ok "redémarrer un service" adm service cups.service
ok "service redémarré" grep -qx 'systemctl restart cups.service' "$T/appels"
for x in lightdm.service dbus.service systemd-logind.service user@1000.service; do ok "service protégé $x" refus 'fermerait votre session' service "$x"; done
ok "service piégé" refus 'refusé' service 'cups.service;id'
ok "caméra coupée" adm camera non
ok "règle écrite" grep -q 'MODE="0000"' /etc/udev/rules.d/72-lumen-camera.rules
ok "caméra rendue" adm camera oui
ok "règle retirée" test ! -e /etc/udev/rules.d/72-lumen-camera.rules
ok "correctifs automatiques" adm maj-auto oui
ok "réglage écrit" grep -q 'Unattended-Upgrade "1"' /etc/apt/apt.conf.d/90lumen-maj-auto
ok "correctifs coupés" adm maj-auto non
ok "réglage coupé" grep -q 'Unattended-Upgrade "0"' /etc/apt/apt.conf.d/90lumen-maj-auto
ok "installer l'antivirus" adm antivirus installer
ok "antivirus demandé" grep -q 'install .*clamav clamav-freshclam' "$T/appels"
ok "signatures relancées" grep -qx 'systemctl restart clamav-freshclam' "$T/appels"
echo 'Remv vieux-paquet [1.0]' > "$T/simul"
ok "nettoyer" adm nettoyer
ok "nettoyage lancé" grep -q 'autoremove' "$T/appels"
echo 'Remv lightdm [1.32]' > "$T/simul"
ok "nettoyage qui casserait Lumen OS : refus" refus 'annulé' nettoyer
ok "désinstallation qui casserait Lumen OS : refus" refus 'besoin de cette appli' desinstaller "$PAQUET"
echo "Remv $PAQUET [1.0]" > "$T/simul"
ok "désinstaller une appli" adm desinstaller "$PAQUET"
ok "retrait lancé" grep -q "remove $PAQUET\$" "$T/appels"
ok "paquet qui n'est pas une appli" refus 'pas installée' desinstaller coreutils
for p in '--purge' 'a b' '' 'Vlc' 'x;y'; do ok "paquet refusé « $p »" refus 'paquet refusé' desinstaller "$p"; done
echo 'Remv linux-image-6.1.0-9-amd64 [6.1]' > "$T/simul"
ok "un ancien noyau peut partir" adm nettoyer
ok "action inconnue" non adm tout-casser

# Pare-feu de l'appli Téléphone : ouvert tant que l'entrée l'est, refermé même si Lumen OS s'arrête d'un coup.
regles() { iptables -S INPUT | grep -c lumen-telephone || true; }
mkfifo "$T/tel"; "$T/lumen-telephone" <"$T/tel" >"$T/tel.out" & TEL=$!
exec 8>"$T/tel"
for _ in $(seq 50); do grep -q ouvert "$T/tel.out" && break; sleep .1; done
ok "téléphone : pare-feu ouvert aux réseaux privés" test "$(regles)" = 4
ok "téléphone : pas à Internet" non sh -c 'iptables -S INPUT | grep lumen-telephone | grep -v -e " -s "'
exec 8>&-; wait "$TEL" || true
ok "téléphone : refermé avec l'appli" test "$(regles)" = 0
mkfifo "$T/tel2"; "$T/lumen-telephone" <"$T/tel2" >"$T/tel2.out" & TEL=$!
exec 8>"$T/tel2"; for _ in $(seq 50); do grep -q ouvert "$T/tel2.out" && break; sleep .1; done
kill "$TEL"; wait "$TEL" || true; exec 8>&-
ok "téléphone : refermé si on l'arrête" test "$(regles)" = 0
ok "téléphone : aucun argument" non "$T/lumen-telephone" 22

echo "$n vérifications, $rates ratée(s)"
[ "$rates" = 0 ]
