#!/usr/bin/env python3
"""Installe vraiment Lumen OS depuis son ISO dans une machine virtuelle, puis essaie le système installé.

Usage : test-installation.py lumen-os_ARCH.iso [dossier des captures] [dossier de travail] [--installe]

Avec --installe, le dossier de travail contient déjà un système installé (disque.qcow2, vars.fd).

1. Mode essai : l'image démarre (UEFI, démarrage sécurisé sur PC) jusqu'au bureau.
2. Installation : l'installateur est utilisé comme par une personne (clavier et souris), sur un disque vide.
3. Système installé : redémarrage, mot de passe refusé puis accepté, antivirus, pare-feu, administration avec le mot de
   passe, mise à jour, puis retour en arrière (depuis les réglages, et depuis le menu de démarrage).

Une capture d'écran est gardée à chaque étape. Durée : environ 20 minutes avec KVM, bien plus sans.
Besoins : qemu-system-x86 et ovmf (ou qemu-system-arm et qemu-efi-aarch64), qemu-utils, python3-pil.
"""
import os, shlex, shutil, sys, tempfile, time

sys.path.insert(0, os.path.dirname(os.path.abspath(__file__)))
from machine import Machine, architecture, bureau_visible

MDP = 'Essai-2026'
FEN = 'Installateur Lumen'
EICAR = r'X5O!P%@AP[4\PZX54(P^)7CC)7}$EICAR-STANDARD-ANTIVIRUS-TEST-FILE!$H+H*'


class Echec(Exception): pass


class Essai:
    def __init__(self, iso: str, captures: str, travail: str):
        self.iso, self.captures, self.debut, self.n = iso, captures, time.time(), 0
        self.m = Machine(travail, architecture(iso))
        self.lent = 1 if self.m.kvm else 4
        self.qui = 'lumen'

    def dire(self, t: str) -> None: print(f'[{int(time.time() - self.debut):5d} s] {t}', flush=True)

    def capture(self, nom: str) -> str:
        self.n += 1
        p = os.path.join(self.captures, f'{self.n:02d}-{nom}.png')
        self.m.capture(p)
        return p

    def ok(self, vrai: bool, t: str) -> None:
        if not vrai:
            self.capture('echec')
            raise Echec(t)
        self.dire(f'✓ {t}')

    # L'écran d'une session Lumen ne s'ouvre qu'avec sa clé.
    ECRAN = 'DISPLAY=:0 XAUTHORITY=/run/user/$(id -u)/lumen-os/cle'

    def x(self, *args: str, delai: int = 120) -> str:
        """Clavier et souris de la personne devant l'écran."""
        cmd = f'export {self.ECRAN}; ' + '; '.join(f'xdotool {a}' if not a.startswith('sleep') else a for a in args)
        return self.m.sh(f'su {self.qui} -c {shlex.quote(cmd)}', delai)

    def bureau(self, delai: int) -> bool:
        fin = time.time() + delai * self.lent
        p = os.path.join(self.captures, 'ecran.png')
        try:
            while time.time() < fin:
                if self.m.capture(p) and bureau_visible(p): return True
                time.sleep(5)
            return False
        finally:
            if os.path.exists(p): os.remove(p)

    # --- 1 et 2 : mode essai et installation -----------------------------------------------------------------------
    def installer(self) -> None:
        m = self.m
        m.demarrer(self.iso)
        self.ok(m.attendre('systemctl is-active lightdm && pgrep -u lumen -x lumen-os', 600 * self.lent), 'le mode essai démarre')
        self.ok(m.attendre('test -s /home/lumen/.Xauthority && (command -v xdotool || { apt-get update -q && apt-get install -y -q xdotool; })', 300 * self.lent), 'outils d’essai prêts')
        time.sleep(10 * self.lent)
        self.x('mousemove 640 400 click 1')
        self.ok(self.bureau(120), 'le bureau s’affiche')
        self.capture('mode-essai')
        # « Tester mon ordinateur », tel qu'on l'ouvre depuis la clé USB. Ses premières mesures sont gardées dès qu'il s'ouvre.
        self.x('key ctrl+alt+space', f'sleep {2 * self.lent}', 'type --delay 80 "tester mon"', f'sleep {2 * self.lent}', 'key Return')
        self.ok(m.attendre("grep -q '\"testpc\":' /home/*/.config/app.lumenos.desktop/config.json", 60 * self.lent), '« Tester mon ordinateur » s’ouvre et mesure')
        time.sleep(2 * self.lent); self.capture('tester-mon-ordinateur')
        self.x('key ctrl+alt+w'); time.sleep(2 * self.lent)

        m.sh(f"(setsid su lumen -c '{self.ECRAN} lumen-install' >/tmp/installateur.log 2>&1 &)")
        self.ok(m.attendre(f"su lumen -c '{self.ECRAN} xdotool search --name \"{FEN}\"'", 60 * self.lent), 'l’installateur s’ouvre')
        # Recherche du matériel terminée : le bouton « Suivant » répond.
        time.sleep(12 * self.lent)
        self.x('key alt+s'); time.sleep(3 * self.lent); self.capture('emplacement')
        self.ok(m.sh('timedatectl show -p Timezone --value') == 'Europe/Paris', 'heure de Paris proposée')
        self.x('key alt+s'); time.sleep(3 * self.lent)
        self.x('key alt+s'); time.sleep(10 * self.lent)
        # « Effacer le disque » : premier choix de la page, à une place fixe dans la fenêtre.
        self.x(f"search --name '{FEN}' windowactivate --sync mousemove --window %1 206 71 click 1"); time.sleep(5 * self.lent); self.capture('disque')
        self.x('key alt+s'); time.sleep(3 * self.lent)
        self.x('type --delay 60 Ada', f"search --name '{FEN}' mousemove --window %1 299 230 click 1", f'type --delay 60 {MDP}', 'key Tab', f'type --delay 60 {MDP}', 'sleep 2')
        self.capture('compte')
        self.x('key alt+s'); time.sleep(4 * self.lent); self.capture('resume')
        self.x('key alt+i'); time.sleep(3 * self.lent)
        self.x('key alt+i')
        self.dire('installation en cours')
        time.sleep(15 * self.lent); self.capture('installation')
        journal = '/home/lumen/.cache/calamares/session.log'
        # Le dossier où l'installateur monte le nouveau système apparaît une fois le disque préparé (long sur une machine lente)…
        self.ok(m.attendre('findmnt -rn | grep -q calamares-root', 300 * self.lent), 'disque préparé')
        fin = time.time() + 1500 * self.lent
        while time.time() < fin:
            # … et disparaît à la fin, réussie ou non.
            if m.sh('findmnt -rn | grep -c calamares-root', 120 * self.lent) == '0': break
            time.sleep(10)
        self.capture('installe')
        with open(os.path.join(self.captures, 'installateur.log'), 'w') as f: f.write(m.sh(f'tail -c 50000 {journal}'))
        self.ok(m.attendre('mount -o ro,subvol=@ $(blkid -t TYPE=btrfs -o device | head -1) /mnt && test -s /mnt/boot/grub/grub.cfg && test -s /mnt/etc/fstab', 30 * self.lent), 'système copié sur le disque')
        # Dernière étape atteinte : « ( 40 / 40 ) ».
        self.ok(m.sh(f"grep -E 'Starting job' {journal} | grep -cE '\\( ([0-9]+) / \\1 \\)'") == '1', 'l’installateur est allé jusqu’au bout')
        m.sh('umount /mnt; sync; systemctl poweroff --no-block'); m.attendre_arret(90 * self.lent); m.arreter()

    # --- 3 : système installé --------------------------------------------------------------------------------------
    def ouvrir(self, nom: str, faux: bool = False) -> None:
        """Démarre sur le disque et déverrouille avec le mot de passe du compte."""
        m = self.m
        m.demarrer(); self.qui = 'ada'
        self.ok(m.attendre('systemctl is-active lightdm && pgrep -u ada -x lumen-os', 400 * self.lent), f'{nom} : la session s’ouvre')
        self.ok(m.attendre('command -v xdotool || { apt-get update -q && apt-get install -y -q xdotool; }', 300 * self.lent), 'Internet et dépôts accessibles')
        time.sleep(15 * self.lent); self.capture(f'{nom}-verrouille')
        coffre = '/home/ada/.local/share/app.lumenos.desktop/coffre.json'
        if faux:
            self.x('mousemove 640 300 click 1', f'sleep {2 * self.lent}', 'type --delay 80 mauvais-mot', 'key Return'); time.sleep(6 * self.lent)
            self.capture(f'{nom}-refuse')
            self.ok(m.sh(f'test -e {coffre} && echo oui') != 'oui', 'mauvais mot de passe refusé')
        self.x('mousemove 640 300 click 1', f'sleep {2 * self.lent}', 'key ctrl+a', f'type --delay 80 {MDP}', 'key Return')
        # Le coffre des mots de passe se crée au premier déverrouillage réussi : preuve que la session est ouverte.
        self.ok(m.attendre(f'test -e {coffre}', 60 * self.lent), 'bon mot de passe accepté')
        time.sleep(5 * self.lent)
        self.capture(f'{nom}-ouvert')

    def session(self, cmd: str, delai: int = 60) -> str:
        """Commande lancée dans la session graphique d'ada, avec ses droits : renvoie sa sortie."""
        self.m.sh("""cat > /tmp/session.sh <<'FIN'
P=$(pgrep -u ada -x lumen-os | head -1)
echo $$ > /sys/fs/cgroup$(cut -d: -f3 /proc/$P/cgroup)/cgroup.procs
while IFS= read -r -d '' v; do case "$v" in DISPLAY=*|XAUTHORITY=*|DBUS_SESSION_BUS_ADDRESS=*|XDG_*|HOME=*|LANG=*) export "$v" ;; esac; done < /proc/$P/environ
exec setpriv --reuid=ada --regid=ada --init-groups bash -c "$1" < /dev/null
FIN""")
        return self.m.sh(f"bash /tmp/session.sh {shlex.quote(cmd)}", delai * self.lent)

    def admin(self, nom: str, cmd: str, delai: int = 60) -> None:
        """Action d'administration lancée dans la session d'ada : la fenêtre du mot de passe s'ouvre, on le tape."""
        self.m.sh('rm -f /tmp/admin.*')
        self.session(f'(setsid sh -c "pkexec {cmd}; echo \\$? > /tmp/admin.fin" > /tmp/admin.log 2>&1 &)')
        self.ok(self.m.attendre(f"su ada -c '{self.ECRAN} xdotool search --onlyvisible --class lxpolkit'", 40 * self.lent), f'{nom} : le mot de passe est demandé')
        time.sleep(2 * self.lent); self.capture(nom)
        self.x(f'type --delay 80 {MDP}', 'key Return')
        fini = self.m.attendre('test -s /tmp/admin.fin', delai * self.lent, 5)
        r = self.m.sh('cat /tmp/admin.fin; tail -5 /tmp/admin.log')
        self.ok(fini and r.split('\n')[0] == '0', f'{nom} : fait' if fini and r.startswith('0') else f'{nom} : {r}')

    def eteindre(self) -> None:
        self.m.sh('sync; systemctl poweroff --no-block'); self.m.attendre_arret(90 * self.lent); self.m.arreter()

    def essayer(self) -> None:
        m, lib = self.m, '/usr/libexec/lumen-os'
        self.ouvrir('premier', faux=True)
        self.ok(m.sh("findmnt -no FSROOT /; findmnt -no FSROOT /home; swapon --noheadings | grep -vc zram; timedatectl show -p Timezone --value") == '/@\n/@home\n1\nEurope/Paris', 'disque, fichier d’échange et heure bien réglés')
        panne = m.sh('systemctl --failed --no-legend --plain')
        self.ok(not panne, f'aucun service en panne {panne}'.rstrip())
        self.ok(m.sh('ufw status | head -1').endswith('active'), 'pare-feu actif')
        self.ok('zram0' in m.sh('swapon --noheadings --show=NAME,PRIO'), 'mémoire compressée active')
        # Flatpak y range le /tmp de chaque appli : trop petit, Chrome ne peut pas ouvrir une grosse extension (AdBlock).
        part = m.sh("echo $(( $(df -k --output=size /run/user/$(id -u ada) | tail -1) * 100 / $(awk '/^MemTotal/{print $2}' /proc/meminfo) ))")
        self.ok(part.isdigit() and int(part) >= 45, f'dossier temporaire des applis assez grand ({part} % de la mémoire)')

        # Une machine virtuelle endormie ne se réveille pas : la demande, d'où qu'elle vienne, ne doit rien figer.
        m.sh('systemctl start systemd-suspend.service'); time.sleep(10 * self.lent)
        self.ok(m.sh('cat /sys/power/suspend_stats/success; systemctl show -p ConditionResult --value systemd-suspend.service') == '0\nno', 'mise en veille sans danger dans une machine virtuelle')

        # Matériel : ce que Debian ne fait que « recommander » et que l'image doit nommer.
        attendus = ['/usr/lib/firmware/mediatek', '/usr/lib/firmware/regulatory.db', '/usr/share/alsa/ucm2/ucm.conf', '/usr/lib/*/spa-0.2/bluez5/libspa-bluez5.so']
        if m.arch == 'amd64': attendus += ['/usr/lib/firmware/i915', '/usr/lib/firmware/xe', '/usr/lib/firmware/nvidia']
        manque = [f for f in attendus if not m.sh(f'ls -d {f} >/dev/null 2>&1 && echo oui').endswith('oui')]
        self.ok(not manque, f'micrologiciels et son du matériel réel présents {manque or ""}'.rstrip())

        # Pilotes : outil prêt, matériel de la machine reconnu, et affichage de secours au menu de démarrage.
        self.ok(m.sh('systemctl is-active lumen-complements.timer; systemctl show -p Result --value lumen-pilotes.service; systemctl show -p ExecMainExitTimestamp --value lumen-pilotes.service | grep -c .') == 'active\nsuccess\n1', 'pilotes vérifiés au démarrage, recherche des manquants programmée')
        self.ok('"' in self.session('lspci -D -mm'), 'noms du matériel lisibles')
        self.ok(m.sh("grep -c -- '--id lumen-secours' /boot/grub/grub.cfg") == '1', 'affichage de secours au menu de démarrage')

        # Clé d'un pilote ajouté (NVIDIA) avec le démarrage sécurisé : demande acceptée par la machine, puis retirée.
        if m.arch == 'amd64':
            r = m.sh('cd /tmp; openssl req -x509 -newkey rsa:2048 -nodes -subj /CN=essai -outform DER -keyout /dev/null -out cle.der 2>/dev/null; '
                     'mokutil --generate-hash=12345678 > cle.mdp && mokutil --import cle.der --hash-file cle.mdp && mokutil --list-new | grep -q CN=essai && echo presentee; mokutil --revoke-import; rm -f cle.der cle.mdp')
            self.ok('presentee' in r.split('\n'), f'clé de pilote présentée à la carte mère ({r})')

        # Ce que Lumen OS demande au système : modes d'alimentation, disques, micrologiciels, applis par défaut, vidéo de l'écran.
        def propriete(service: str, chemin: str, nom: str) -> str:
            return self.session(f'busctl --system get-property {service} {chemin} {service} {nom}')
        r = propriete('net.hadess.PowerProfiles', '/net/hadess/PowerProfiles', 'ActiveProfile')
        self.ok(r.startswith('s "'), f'modes d’alimentation disponibles ({r})')
        r = propriete('org.freedesktop.fwupd', '/', 'DaemonVersion')
        self.ok(r.startswith('s "'), f'micrologiciels : service disponible ({r})')
        r = self.session('xdg-mime query default application/pdf')
        self.ok(r == 'lumen-os-ouvrir.desktop', f'les PDF s’ouvrent dans Lumen OS ({r})')
        manque = [e for e in ('ximagesrc', 'vp8enc', 'webmmux', 'opusenc', 'pulsesrc', 'audiomixer', 'videoscale') if not m.sh(f'gst-inspect-1.0 --exists {e} && echo oui').endswith('oui')]
        self.ok(not manque, f'enregistrement de l’écran possible {manque or ""}'.rstrip())
        self.ok(m.sh('command -v pdftotext') != '', 'recherche dans les PDF possible')
        self.ok(self.session('/usr/lib/lumen-os/moteur/lumen-moteur --essai && echo oui').endswith('oui'), 'moteur de l’assistant prêt pour ce processeur')
        # Sans carte graphique ici, le calcul par Vulkan doit quand même se charger (bibliothèque et pilotes livrés).
        self.ok('libggml-vulkan.so' in self.session('/usr/lib/lumen-os/moteur/lumen-moteur --cartes 2>&1'), 'calcul sur la carte graphique prêt à servir')

        # VPN, comme l'ajoute Paramètres › Réseau : le compte y a droit sans mot de passe.
        vpn = '[Interface]\nPrivateKey = yAnz5TF+lXXJte14tji3zlMNq+hd2rYUIgJBgB3fBmk=\nAddress = 10.99.0.2/32\n[Peer]\nPublicKey = xTIBA5rboUvnH4htodjb6e697QjLERt1NAB4mZqp8Dg=\nAllowedIPs = 10.99.0.0/24\nEndpoint = 192.0.2.1:51820\n'
        self.session(f"printf %s {shlex.quote(vpn)} > ~/essai.conf; nmcli connection import type wireguard file ~/essai.conf; nmcli connection up essai; rm ~/essai.conf")
        self.ok('essai:wireguard:' in self.session('nmcli -t -f NAME,TYPE,ACTIVE connection show --active'), 'VPN ajouté et connecté')
        self.session('nmcli connection delete essai')
        self.ok('openvpn' in m.sh('ls /usr/lib/NetworkManager/VPN/'), 'OpenVPN pris en charge')

        # Antivirus : signatures, puis le fichier d'essai standard, inoffensif, dans Téléchargements.
        # Pendant l'attente, la souris bouge : sans personne devant lui, l'ordinateur se verrouillerait. ESSAI_SIGNATURES raccourcit l'attente
        # (en secondes) là où les signatures ne peuvent pas être téléchargées.
        bouger = f"su ada -c '{self.ECRAN} xdotool mousemove_relative 1 0 mousemove_relative -- -1 0'"
        if m.attendre(f'{bouger}; ls /var/lib/clamav/daily.c?d /var/lib/clamav/main.c?d', int(os.environ.get('ESSAI_SIGNATURES', 600 * self.lent)), 15):
            m.sh(f"printf %s {shlex.quote(EICAR)} > /tmp/f; chmod 644 /tmp/f; su ada -c 'cp /tmp/f ~/Téléchargements/facture.exe'; rm /tmp/f")
            self.ok(m.attendre('test ! -e /home/ada/Téléchargements/facture.exe && ls /home/ada/.local/share/app.lumenos.desktop/quarantaine/*.q', 120 * self.lent), 'menace mise en quarantaine')
            self.capture('antivirus')
        else: self.dire('– antivirus NON ESSAYÉ : signatures impossibles à télécharger ici')

        self.admin('administration', f'{lib}/lumen-admin nom essai-lumen')
        self.ok(m.sh('hostname') == 'essai-lumen', 'nom de l’ordinateur changé')
        self.admin('mise-a-jour', f'{lib}/lumen-maj installer', 1200)
        copie = m.sh('head -1 /var/lib/lumen-os/retours').split('|')[0]
        self.ok(len(copie) == 15, f'système copié avant la mise à jour ({copie})')

        # Après la « mise à jour ratée » : un fichier du système et un fichier personnel, dont seul le second doit rester.
        m.sh('echo rate > /etc/essai-marqueur; su ada -c "echo garde > ~/Documents/essai.txt"')
        self.ok(m.sh(f'{lib}/lumen-retour restaurer {copie} && echo oui', 120 * self.lent).endswith('oui'), 'retour en arrière demandé')
        self.eteindre()
        self.ouvrir('retour')
        self.ok(m.sh('findmnt -no FSROOT /; ls /etc/essai-marqueur 2>/dev/null; cat /home/ada/Documents/essai.txt') == '/@\ngarde', 'système d’avant revenu, fichiers personnels gardés')

        # Depuis le menu de démarrage, comme si le système ne s'ouvrait plus.
        t = m.sh(f"grep -o \"menuentry '[^']*'\" /boot/grub/lumen-retour.cfg | tail -1 | cut -d\"'\" -f2")
        self.ok(t.startswith('Lumen OS du '), f'copie au menu de démarrage : {t}')
        m.sh(f"grub-reboot 'Revenir en arrière (avant une mise à jour)>{t}'")
        self.eteindre()
        self.ouvrir('copie')
        self.ok(m.sh('findmnt -no FSROOT /').startswith('/@retour-'), 'démarré sur la copie')
        self.ok(m.sh(f'{lib}/lumen-retour garder && echo oui', 120 * self.lent).endswith('oui'), 'copie gardée')
        self.eteindre()
        self.ouvrir('garde')
        self.ok(m.sh('findmnt -no FSROOT /') == '/@', 'la copie est devenue le système habituel')

        # Bureau arrêté net : il revient seul, verrouillé, sans fermer la session.
        avant, session = m.sh('pgrep -u ada -x lumen-os | head -1'), m.sh('pgrep -u ada -x openbox | head -1')
        m.sh(f'kill -9 {avant}')
        self.ok(m.attendre(f'P=$(pgrep -u ada -x lumen-os | head -1); test -n "$P" && test "$P" != {avant}', 60 * self.lent), 'bureau relancé après un arrêt brutal')
        self.ok(session != '' and m.sh('pgrep -u ada -x openbox | head -1') == session, 'la session et les autres applis sont restées ouvertes')
        time.sleep(10 * self.lent); self.capture('relance')
        # Pilote graphique en cause : l'ordinateur s'ouvre quand même avec l'affichage de secours, une fois, puis normalement.
        # Seulement avec KVM : un démarrage de plus prendrait trop longtemps sinon.
        if m.kvm:
            m.sh('grub-reboot lumen-secours')
            self.eteindre()
            self.ouvrir('secours')
            self.ok(m.sh('grep -cw nomodeset /proc/cmdline; grub-editenv - list | grep -c next_entry=.') == '1\n0', 'ouvert avec l’affichage de secours, démarrage suivant normal')
        self.eteindre()


def main() -> int:
    args = [a for a in sys.argv[1:] if not a.startswith('--')]
    iso, captures = args[0], args[1] if len(args) > 1 else 'captures'
    travail = args[2] if len(args) > 2 else tempfile.mkdtemp()
    os.makedirs(captures, exist_ok=True)
    e = Essai(iso, captures, travail)
    try:
        if '--installe' not in sys.argv: e.installer()
        e.essayer()
        e.dire('tout est bon')
        return 0
    except (Echec, TimeoutError, RuntimeError) as x:
        print(f'ÉCHEC : {x}', file=sys.stderr, flush=True)
        return 1
    finally:
        e.m.arreter()
        if len(args) <= 2: shutil.rmtree(travail, ignore_errors=True)


if __name__ == '__main__':
    sys.exit(main())
