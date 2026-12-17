#!/usr/bin/env python3
"""Test de démarrage de l'ISO : la démarre dans QEMU en UEFI avec le démarrage sécurisé
(Secure Boot) activé, et attend que le bureau Lumen OS s'affiche.

Usage : test-demarrage.py lumen-os_amd64.iso [dossier des captures]

Toutes les 15 secondes, une capture de l'écran est prise ; le test réussit quand on y voit
la barre des tâches claire en bas, sous le fond d'écran (ni écran noir, ni écran blanc).
Sinon un clic est envoyé : il ouvre l'écran de verrouillage par lequel Lumen OS démarre
(un clic, contrairement à une touche, n'arrête pas le compte à rebours du menu de démarrage).
Il échoue au bout de 12 minutes avec KVM (40 sans). La dernière capture est gardée.
Besoins : qemu-system-x86, ovmf, python3-pil.
"""
import os, shutil, socket, subprocess, sys, tempfile, time
from PIL import Image, ImageStat

OVMF = '/usr/share/OVMF'


def bureau_visible(png: str) -> bool:
    """Vrai si l'image montre le bureau : bande du bas claire et unie (barre des tâches),
    nettement plus claire que le fond d'écran juste au-dessus."""
    im = Image.open(png).convert('L')
    w, h = im.size
    barre = ImageStat.Stat(im.crop((0, h - 40, w, h)))
    fond = ImageStat.Stat(im.crop((0, h - 140, w, h - 60)))
    return barre.mean[0] > 170 and barre.stddev[0] < 35 and barre.mean[0] - fond.mean[0] > 50


def moniteur(sock: str, *cmds: str) -> None:
    with socket.socket(socket.AF_UNIX) as s:
        s.connect(sock)
        s.settimeout(10)
        s.recv(4096)  # bannière
        for cmd in cmds:
            s.sendall((cmd + '\n').encode())
            time.sleep(1)


def main() -> int:
    iso = sys.argv[1]
    out = sys.argv[2] if len(sys.argv) > 2 else '.'
    os.makedirs(out, exist_ok=True)
    tmp = tempfile.mkdtemp()
    vars_ = os.path.join(tmp, 'vars.fd')
    # Variables UEFI avec les clés des PC du commerce : le démarrage sécurisé y est actif.
    shutil.copy(f'{OVMF}/OVMF_VARS_4M.ms.fd', vars_)
    kvm = os.access('/dev/kvm', os.W_OK)
    sock = os.path.join(tmp, 'mon.sock')
    qemu = subprocess.Popen([
        'qemu-system-x86_64', '-m', '4096', '-smp', '4',
        '-machine', 'q35,smm=on', '-global', 'driver=cfi.pflash01,property=secure,value=on',
        '-drive', f'if=pflash,format=raw,unit=0,readonly=on,file={OVMF}/OVMF_CODE_4M.secboot.fd',
        '-drive', f'if=pflash,format=raw,unit=1,file={vars_}',
        *(['-accel', 'kvm', '-cpu', 'host'] if kvm else ['-accel', 'tcg,thread=multi', '-cpu', 'max']),
        '-cdrom', iso, '-boot', 'd', '-vga', 'std', '-display', 'none',
        '-monitor', f'unix:{sock},server,nowait', '-nic', 'user,model=virtio-net-pci',
    ])
    debut = time.time()
    fin = debut + (12 if kvm else 40) * 60
    capture = os.path.join(out, 'demarrage.png')
    print(f"Démarrage de {iso} (UEFI, démarrage sécurisé, {'KVM' if kvm else 'sans KVM'})", flush=True)
    try:
        while time.time() < fin:
            time.sleep(15)
            if qemu.poll() is not None:
                print('QEMU s’est arrêté', file=sys.stderr)
                return 1
            ppm = os.path.join(tmp, 'ecran.ppm')
            try:
                moniteur(sock, f'screendump {ppm}')
                Image.open(ppm).save(capture)
            except (OSError, socket.error):
                continue
            if bureau_visible(capture):
                print(f'Bureau Lumen OS affiché après {round(time.time() - debut)} s', flush=True)
                return 0
            try:
                moniteur(sock, 'mouse_button 1', 'mouse_button 0')
            except (OSError, socket.error):
                pass
        print('Le bureau ne s’est pas affiché à temps : voir la dernière capture', file=sys.stderr)
        return 1
    finally:
        qemu.kill()
        shutil.rmtree(tmp, ignore_errors=True)


if __name__ == '__main__':
    sys.exit(main())
