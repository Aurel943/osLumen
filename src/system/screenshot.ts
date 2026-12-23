/** Capture d'écran, enregistrée en PNG dans Images › Captures d'écran (via l'interface FileSystem). */
import { fs, freeName, type Path } from '../fs';
import { inTauri } from '../core/env';
import { toast } from '../shell/toast';
import { errText, isSession } from './controls';

const pad = (n: number) => String(n).padStart(2, '0');

/** Écran de la session Lumen OS (X11, côté Rust) : en-tête largeur/hauteur puis pixels RGBA. */
async function fromSession(): Promise<HTMLCanvasElement> {
  const { invoke } = await import('@tauri-apps/api/core');
  const buf = new Uint8Array(await invoke<ArrayBuffer>('screen_capture'));
  const v = new DataView(buf.buffer, buf.byteOffset), w = v.getUint32(0, true), h = v.getUint32(4, true);
  const c = document.createElement('canvas'); c.width = w; c.height = h;
  c.getContext('2d')!.putImageData(new ImageData(new Uint8ClampedArray(buf.buffer, buf.byteOffset + 8, w * h * 4), w, h), 0, 0);
  return c;
}

/** Ailleurs : partage d'écran du navigateur (il demande quoi capturer), une seule image. */
async function fromDisplayMedia(): Promise<HTMLCanvasElement> {
  if (!navigator.mediaDevices?.getDisplayMedia) throw new Error('la capture d’écran n’est pas disponible ici');
  const s = await navigator.mediaDevices.getDisplayMedia({ video: true, audio: false });
  try {
    const v = document.createElement('video'); v.muted = true; v.srcObject = s; await v.play();
    await new Promise(r => setTimeout(r, 250));
    const c = document.createElement('canvas'); c.width = v.videoWidth; c.height = v.videoHeight;
    c.getContext('2d')!.drawImage(v, 0, 0);
    return c;
  } finally { s.getTracks().forEach(t => t.stop()); }
}

/** Premier nom libre dans Images › Captures d'écran, dossier créé au besoin. */
export async function nouveauFichier(quoi: string, ext: string): Promise<Path> {
  const pics = fs().special.pictures, dir: Path = [...pics, 'Captures d’écran'], d = new Date();
  for (const x of [pics, dir]) if (!(await fs().stat(x))) await fs().mkdir(x);
  return [...dir, await freeName(dir, `${quoi} du ${pad(d.getDate())}-${pad(d.getMonth() + 1)}-${d.getFullYear()} à ${pad(d.getHours())}.${pad(d.getMinutes())}.${pad(d.getSeconds())}`, ext)];
}

/** Prend la capture et l'enregistre ; renvoie son chemin. `open` : action au clic sur la notification. */
export async function screenshot(open?: (p: Path) => void): Promise<Path | null> {
  try {
    const canvas = inTauri() && await isSession() ? await fromSession() : await fromDisplayMedia();
    const flash = document.createElement('div'); flash.className = 'flash'; document.body.append(flash); setTimeout(() => flash.remove(), 400);
    const p = await nouveauFichier('Capture', '.png'), name = p.at(-1)!;
    await fs().writeImage(p, canvas.toDataURL('image/png'));
    toast('Capture d’écran enregistrée', `Images › Captures d’écran › ${name}`, null, open ? () => open(p) : undefined);
    return p;
  } catch (e) {
    if (e instanceof DOMException && e.name === 'NotAllowedError') return null; // partage refusé par l'utilisateur
    toast('Capture impossible', errText(e), 'error');
    return null;
  }
}
