"""Machine virtuelle d'essai (QEMU), pilotée de l'extérieur sans modifier l'image de Lumen OS.

Les essais envoient des commandes au système par un port série virtuel. Le petit service qui les exécute n'est pas dans
l'image : QEMU le transmet au démarrage par les « identifiants système » de systemd (tables SMBIOS de la machine). Un vrai
ordinateur n'a ni ces identifiants, ni ce port.
"""
import base64, os, platform, shutil, socket, subprocess, time

ARM = 'arm64'
SERVICE = """[Unit]
Description=Essais de Lumen OS
After=basic.target
[Service]
Type=simple
Restart=always
RestartSec=2
ExecStart=/bin/bash -c 'exec 3<>/dev/virtio-ports/essai; while read -r n l <&3; do o="$(echo "$l" | base64 -d | bash 2>&1 3>&- | tail -c 60000)"; r=${PIPESTATUS[0]}; echo "$n $(echo "$o" | base64 -w0)" >&3; done'
"""


def architecture(iso: str) -> str:
    return ARM if ARM in os.path.basename(iso) else 'amd64'


class Machine:
    def __init__(self, dossier: str, arch: str = 'amd64', memoire: int = 4096):
        self.d, self.arch, self.memoire = dossier, arch, memoire
        os.makedirs(dossier, exist_ok=True)
        self.mon, self.port = f'{dossier}/moniteur.sock', f'{dossier}/port.sock'
        self.disque, self.vars = f'{dossier}/disque.qcow2', f'{dossier}/vars.fd'
        self.qemu = self.s = None
        self.n, self.pret = 0, False
        hote = {'aarch64': ARM, 'x86_64': 'amd64'}.get(platform.machine())
        self.kvm = hote == arch and os.access('/dev/kvm', os.W_OK)

    # --- Machine ---------------------------------------------------------------------------------------------------
    def demarrer(self, iso: str | None = None, disque: bool = True, essai: bool = True) -> None:
        """Démarre sur l'image, ou sur le disque si `iso` est absente. La machine s'arrête au lieu de redémarrer."""
        self.arreter(); self.pret = False
        for s in (self.mon, self.port):
            if os.path.exists(s): os.remove(s)
        if self.arch == ARM:
            aa = '/usr/share/AAVMF'
            code, modele = f'{aa}/AAVMF_CODE.fd', f'{aa}/AAVMF_VARS.fd'
            base = ['qemu-system-aarch64', '-machine', 'virt,gic-version=max' if self.kvm else 'virt',
                    '-device', 'virtio-gpu-pci', '-device', 'qemu-xhci', '-device', 'usb-kbd', '-device', 'usb-tablet']
        else:
            # Clés des PC du commerce : le démarrage sécurisé est actif.
            ov = '/usr/share/OVMF'
            code, modele = f'{ov}/OVMF_CODE_4M.secboot.fd', f'{ov}/OVMF_VARS_4M.ms.fd'
            base = ['qemu-system-x86_64', '-machine', 'q35,smm=on', '-global', 'driver=cfi.pflash01,property=secure,value=on', '-vga', 'std']
        if not os.path.exists(self.vars): shutil.copy(modele, self.vars)
        if disque and not os.path.exists(self.disque):
            subprocess.run(['qemu-img', 'create', '-q', '-f', 'qcow2', self.disque, '24G'], check=True)
        cmd = [*base, '-m', str(self.memoire), '-smp', '4',
               *(['-accel', 'kvm', '-cpu', 'host'] if self.kvm else ['-accel', 'tcg,thread=multi', '-cpu', 'max' if self.arch != ARM else 'cortex-a72']),
               '-drive', f'if=pflash,format=raw,unit=0,readonly=on,file={code}', '-drive', f'if=pflash,format=raw,unit=1,file={self.vars}',
               '-display', 'none', '-no-reboot', '-monitor', f'unix:{self.mon},server,nowait', '-nic', 'user,model=virtio-net-pci']
        if disque: cmd += ['-drive', f'if=none,id=d0,file={self.disque},format=qcow2,cache=unsafe,discard=unmap', '-device', 'virtio-blk-pci,drive=d0,bootindex=2']
        if iso: cmd += ['-drive', f'if=none,id=cd,media=cdrom,readonly=on,file={iso}', '-device', 'virtio-scsi-pci', '-device', 'scsi-cd,drive=cd,bootindex=1']
        if essai:
            def cred(nom: str, texte: str) -> list[str]:
                return ['-smbios', f'type=11,value=io.systemd.credential.binary:{nom}={base64.b64encode(texte.encode()).decode()}']
            cmd += ['-device', 'virtio-serial-pci', '-chardev', f'socket,id=essai,path={self.port},server=on,wait=off', '-device', 'virtserialport,chardev=essai,name=essai',
                    *cred('systemd.extra-unit.essai.service', SERVICE), *cred('systemd.unit-dropin.multi-user.target', '[Unit]\nWants=essai.service\n')]
        self.qemu = subprocess.Popen(cmd, start_new_session=True)

    def vivante(self) -> bool: return self.qemu is None or self.qemu.poll() is None

    def attendre_arret(self, delai: int) -> bool:
        try: self.qemu.wait(delai)
        except subprocess.TimeoutExpired: return False
        self.fermer(); return True

    def fermer(self) -> None:
        if self.s: self.s.close()
        self.s = None

    def arreter(self) -> None:
        self.fermer()
        if self.qemu and self.qemu.poll() is None:
            self.qemu.kill(); self.qemu.wait()
        self.qemu = None

    def moniteur(self, *cmds: str) -> None:
        with socket.socket(socket.AF_UNIX) as s:
            s.connect(self.mon); s.settimeout(10); s.recv(4096)
            for c in cmds: s.sendall((c + '\n').encode()); time.sleep(1)

    def capture(self, png: str) -> bool:
        from PIL import Image
        ppm = f'{self.d}/ecran.ppm'
        try:
            self.moniteur(f'screendump {ppm}'); Image.open(ppm).save(png); return True
        except (OSError, socket.error): return False

    # --- Commandes dans le système ---------------------------------------------------------------------------------
    def sh(self, cmd: str, delai: int = 120) -> str:
        """Exécute une commande (administrateur) et renvoie sa sortie ; TimeoutError si le système ne répond pas."""
        self.reveiller(delai)
        return self._sh(cmd, delai)

    def reveiller(self, delai: int) -> None:
        """Une ligne envoyée avant que le système n'écoute est perdue : on l'appelle jusqu'à ce qu'il réponde."""
        fin = time.time() + delai
        while not self.pret:
            try: self._sh('true', 10); self.pret = True
            except TimeoutError:
                if time.time() > fin: raise TimeoutError(f'le système ne répond pas en {delai} s') from None

    def _sh(self, cmd: str, delai: int) -> str:
        self.n += 1
        fin, tampon = time.time() + delai, b''
        envoye = False
        while time.time() < fin:
            if not self.vivante():
                c = self.qemu.returncode  # Négatif : QEMU lui-même a planté (signal), le système essayé n'y est pour rien.
                raise RuntimeError('la machine virtuelle s’est arrêtée' + (f' : QEMU a planté (signal {-c})' if c < 0 else ''))
            try:
                if not self.s:
                    self.s = socket.socket(socket.AF_UNIX); self.s.connect(self.port); self.s.settimeout(2)
                if not envoye:
                    self.s.sendall(f'{self.n} {base64.b64encode(cmd.encode()).decode()}\n'.encode()); envoye = True
                b = self.s.recv(65536)
                if not b: self.fermer(); time.sleep(1); continue
                tampon += b
                *lignes, tampon = tampon.split(b'\n')
                for l in lignes:
                    n, _, r = l.partition(b' ')
                    if n == str(self.n).encode(): return base64.b64decode(r).decode(errors='replace').rstrip('\n')
            except socket.timeout: pass
            except OSError: self.fermer(); time.sleep(2)
        raise TimeoutError(f'pas de réponse à « {cmd[:80]} » en {delai} s')

    def attendre(self, cmd: str, delai: int = 300, pas: float = 3) -> bool:
        """Répète une commande jusqu'à ce qu'elle affiche « oui »."""
        fin = time.time() + delai
        while time.time() < fin:
            if self.sh(f'{{ {cmd} ; }} >/dev/null 2>&1 && echo oui', max(30, int(fin - time.time()))) == 'oui': return True
            time.sleep(pas)
        return False


def bureau_visible(png: str) -> bool:
    """Vrai si l'image montre le bureau : bande du bas claire (barre des tâches), nettement plus claire que le fond
    d'écran juste au-dessus, et d'une même couleur sur plus de la moitié, quel que soit le nombre d'icônes posées dessus."""
    from PIL import Image, ImageStat
    im = Image.open(png).convert('L')
    w, h = im.size
    bande = im.crop((0, h - 40, w, h))
    clair = ImageStat.Stat(bande).median[0]
    unis = sum(bande.histogram()[max(0, clair - 12):clair + 13]) / (w * 40)
    fond = ImageStat.Stat(im.crop((0, h - 140, w, h - 60)))
    return clair > 170 and unis > 0.6 and clair - fond.mean[0] > 50
