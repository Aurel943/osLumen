/** Capture d'écran, enregistrée en PNG dans Images › Captures d'écran (via l'interface FileSystem). */
import { fs, freeName, type Path } from '../fs';
import { inTauri } from '../core/env';
import { toast } from '../shell/toast';
import { errText, isSession } from './controls';
import { TOPS, echelle, ecranPrincipal, onDeskExt, ordre } from './extwin';
import { decouper, entre } from './decoupe';
import { deskWins, isMin } from '../wm/wm';
import type { Rect } from '../wm/snap';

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

const copie = (src: HTMLCanvasElement, x: number, y: number, w: number, h: number): HTMLCanvasElement => {
  const c = document.createElement('canvas'); c.width = Math.max(1, Math.round(w)); c.height = Math.max(1, Math.round(h));
  c.getContext('2d')!.drawImage(src, -Math.round(x), -Math.round(y));
  return c;
};
/** Fenêtres visibles, en pixels de la page, de la plus haute à la plus basse. */
function fenetres(session: boolean): Rect[] {
  const k = echelle(), e = ecranPrincipal();
  const l: [number, Rect][] = deskWins().filter(w => !isMin(w)).map(w => { const r = w.el.getBoundingClientRect(); return [session ? ordre(w.id) : +w.el.style.zIndex, { x: r.x, y: r.y, w: r.width, h: r.height }]; });
  if (session) for (const w of TOPS) if (!w.hidden && onDeskExt(w)) l.push([ordre(w.id), { x: (w.x - e.x) / k, y: (w.y - e.y) / k, w: w.w / k, h: w.h / k }]);
  return l.sort((a, b) => b[0] - a[0]).map(x => x[1]);
}
/** Ce qu'on capture : tout l'écran, une partie choisie à la souris, ou la fenêtre active. */
export type Quoi = 'tout' | 'choix' | 'fenetre';
let enCours = false;

/** Prend la capture et l'enregistre ; renvoie son chemin. `open` : action au clic sur la notification. */
export async function screenshot(open?: (p: Path) => void, quoi: Quoi = 'tout'): Promise<Path | null> {
  if (enCours) return null;
  enCours = true;
  try {
    const session = inTauri() && await isSession(), vues = fenetres(session);
    let canvas = session ? await fromSession() : await fromDisplayMedia();
    if (quoi !== 'tout') {
      // L'image couvre tous les écrans : le choix se fait sur le principal, celui de Lumen.
      const e = session ? ecranPrincipal() : { x: 0, y: 0, w: canvas.width, h: canvas.height };
      canvas = copie(canvas, e.x, e.y, e.w, e.h);
      if (session) void import('@tauri-apps/api/window').then(m => m.getCurrentWindow().setFocus()).catch(() => {});
      const r = session && quoi === 'fenetre' && vues[0] ? entre(vues[0].x, vues[0].y, vues[0].x + vues[0].w, vues[0].y + vues[0].h, innerWidth, innerHeight) : await decouper(canvas, session ? vues : []);
      if (!r) return null;
      const k = canvas.width / innerWidth, ky = session ? k : canvas.height / innerHeight;
      canvas = copie(canvas, r.x * k, r.y * ky, r.w * k, r.h * ky);
    }
    const flash = document.createElement('div'); flash.className = 'flash'; document.body.append(flash); setTimeout(() => flash.remove(), 400);
    const p = await nouveauFichier('Capture', '.png'), name = p.at(-1)!;
    await fs().writeImage(p, canvas.toDataURL('image/png'));
    toast('Capture d’écran enregistrée', `Images › Captures d’écran › ${name}`, null, open ? () => open(p) : undefined);
    return p;
  } catch (e) {
    if (e instanceof DOMException && e.name === 'NotAllowedError') return null; // partage refusé par l'utilisateur
    toast('Capture impossible', errText(e), 'error');
    return null;
  } finally { enCours = false; }
}
