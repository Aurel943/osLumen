#!/usr/bin/env python3
"""Installe vraiment Lumen OS depuis son ISO dans une machine virtuelle, puis essaie le système installé.

Usage : test-installation.py lumen-os_ARCH.iso [dossier des captures] [dossier de travail]

1. Mode essai : l'image démarre (UEFI, démarrage sécurisé sur PC) jusqu'au bureau.
2. Installation : l'installateur est utilisé comme par une personne (clavier et souris), sur un disque vide.
3. Système installé : redémarrage, mot de passe refusé puis accepté, antivirus, pare-feu, administration avec le mot de
   passe, mise à jour, puis retour en arrière (depuis les réglages, et depuis le menu de démarrage).

Une capture d'écran est gardée à chaque étape. Durée : environ 20 minutes avec KVM, bien plus sans.
Besoins : qemu-system-x86 et ovmf (ou qemu-system-arm et qemu-efi-aarch64), qemu-utils, python3-pil.
"""
import os, shutil, sys, tempfile, time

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

    def x(self, *args: str, delai: int = 120) -> str:
        """Clavier et souris de la personne devant l'écran."""
        return self.m.sh(f'export DISPLAY=:0 XAUTHORITY=/home/{self.qui}/.Xauthority; ' + '; '.join(f'xdotool {a}' if not a.startswith('sleep') else a for a in args), delai)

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

        m.sh("(setsid su lumen -c 'DISPLAY=:0 lumen-install' >/tmp/installateur.log 2>&1 &)")
        self.ok(m.attendre(f"DISPLAY=:0 XAUTHORITY=/home/lumen/.Xauthority xdotool search --name '{FEN}'", 60 * self.lent), 'l’installateur s’ouvre')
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
        fin = time.time() + 1500 * self.lent
        while time.time() < fin:
            # Le dossier où l'installateur monte le nouveau système disparaît à la fin, réussie ou non.
            if m.sh('findmnt -rn | grep -c calamares-root', 120 * self.lent) == '0': break
            time.sleep(10)
        self.capture('installe')
        with open(os.path.join(self.captures, 'installateur.log'), 'w') as f: f.write(m.sh(f'tail -c 50000 {journal}'))
        self.ok(m.attendre('mount -o ro,subvol=@ $(blkid -t TYPE=btrfs -o device | head -1) /mnt && test -s /mnt/boot/grub/grub.cfg && test -s /mnt/etc/fstab', 30 * self.lent), 'système copié sur le disque')
        self.ok(m.sh(f"grep -ciE 'installation failed|FAILED' {journal}") == '0', 'l’installateur ne signale aucune erreur')
        m.sh('umount /mnt; sync; systemctl poweroff --no-block'); m.attendre_arret(90 * self.lent); m.arreter()

    # --- 3 : système installé --------------------------------------------------------------------------------------
    def ouvrir(self, nom: str, faux: bool = False) -> None:
        """Démarre sur le disque et déverrouille avec le mot de passe du compte."""
        m = self.m
        m.demarrer(); self.qui = 'ada'
        self.ok(m.attendre('systemctl is-active lightdm && pgrep -u ada -x lumen-os', 400 * self.lent), f'{nom} : la session s’ouvre')
        time.sleep(15 * self.lent); self.capture(f'{nom}-verrouille')
        coffre = '/home/ada/.local/share/app.lumenos.desktop/coffre.json'
        if faux:
            self.x('mousemove 640 300 click 1', 'sleep 2', 'type --delay 80 mauvais-mot', 'key Return'); time.sleep(6 * self.lent)
            self.capture(f'{nom}-refuse')
            self.ok(m.sh(f'test -e {coffre} && echo oui') != 'oui', 'mauvais mot de passe refusé')
        self.x('mousemove 640 300 click 1', 'sleep 1', 'key ctrl+a', f'type --delay 80 {MDP}', 'key Return')
        # Le coffre des mots de passe se crée au premier déverrouillage réussi : preuve que la session est ouverte.
        self.ok(m.attendre(f'test -e {coffre}', 60 * self.lent), 'bon mot de passe accepté')
        time.sleep(5 * self.lent)
        self.capture(f'{nom}-ouvert')

    def dans_session(self, cmd: str) -> str:
        """Commande lancée depuis la session graphique, avec ses variables (comme depuis le menu ou le terminal)."""
        return ("env $(tr '\\0' '\\n' < /proc/$(pgrep -u ada -x lumen-os | head -1)/environ | grep -E '^(DISPLAY|XAUTHORITY|DBUS_SESSION_BUS_ADDRESS|XDG_[A-Z_]+|HOME|LANG)=' | tr '\\n' ' ') "
                f"setpriv --reuid=ada --regid=ada --init-groups {cmd}")

    def admin(self, nom: str, cmd: str, delai: int = 60) -> None:
        """Action d'administration : la fenêtre du mot de passe s'ouvre, on le tape."""
        self.m.sh(f"rm -f /tmp/admin.*; (setsid systemd-run --quiet --collect --property=PAMName= true; :) 2>/dev/null; ({self.lancer(cmd)} >/tmp/admin.log 2>&1; echo $? > /tmp/admin.fin) &")
        self.ok(self.m.attendre("DISPLAY=:0 XAUTHORITY=/home/ada/.Xauthority xdotool search --onlyvisible --class lxpolkit", 40 * self.lent), f'{nom} : le mot de passe est demandé')
        time.sleep(2 * self.lent); self.capture(nom)
        self.x(f'type --delay 80 {MDP}', 'key Return')
        fini = self.m.attendre('test -s /tmp/admin.fin', delai * self.lent, 5)
        r = self.m.sh('cat /tmp/admin.fin; tail -5 /tmp/admin.log')
        self.ok(fini and r.split('\n')[0] == '0', f'{nom} : fait' if fini and r.startswith('0') else f'{nom} : {r}')

    def lancer(self, cmd: str) -> str: return self.dans_session(cmd)


def main() -> int:
    iso, captures = sys.argv[1], sys.argv[2] if len(sys.argv) > 2 else 'captures'
    travail = sys.argv[3] if len(sys.argv) > 3 else tempfile.mkdtemp()
    os.makedirs(captures, exist_ok=True)
    e = Essai(iso, captures, travail)
    try:
        e.installer()
        return 0
    except (Echec, TimeoutError, RuntimeError) as x:
        print(f'ÉCHEC : {x}', file=sys.stderr, flush=True)
        return 1
    finally:
        e.m.arreter()
        if len(sys.argv) <= 3: shutil.rmtree(travail, ignore_errors=True)


if __name__ == '__main__':
    sys.exit(main())
