/**
 * Loupe (Paramètres › Accessibilité, session Lumen OS) : un cadre montre en grand ce qui entoure la souris, dans toutes
 * les applis. Il change de coin quand la souris s'approche, pour ne jamais se montrer lui-même.
 */
import './loupe.css';
import { $, h } from '../core/dom';
import { inTauri } from '../core/env';
import { S, saveS } from '../settings/state';
import { isSession } from '../system/controls';
import { echelle, ecranPrincipal } from '../system/extwin';
import { refreshApp } from '../wm/wm';
import { isLocked } from './session';

const L = 460, H = 270;
export const FORCES = [2, 3, 4, 6];
export interface Rect { x: number; y: number; w: number; h: number }
/** Coin où se mettre : on ne change que si la zone agrandie touche le cadre. `coins` va du préféré au dernier recours. */
export function coin(actuel: number, coins: Rect[], sx: number, sy: number, mx: number, my: number): number {
  const libre = (r: Rect) => sx + mx < r.x || sx - mx > r.x + r.w || sy + my < r.y || sy - my > r.y + r.h;
  if (libre(coins[actuel])) return actuel;
  const i = coins.findIndex(libre); return i < 0 ? actuel : i;
}
let el: HTMLElement | null = null, place = 0, tour = 0;

async function boucle(t: number): Promise<void> {
  const { invoke } = await import('@tauri-apps/api/core');
  const cv = $<HTMLCanvasElement>('canvas', el!), x = cv.getContext('2d')!, tampon = document.createElement('canvas');
  while (t === tour && el) {
    const k = echelle(), f = S.loupe, e = ecranPrincipal();
    if (document.hidden || isLocked()) { el.hidden = true; await new Promise(r => setTimeout(r, 500)); continue; }
    el.hidden = false;
    try {
      const b = new Uint8Array(await invoke<ArrayBuffer>('loupe_image', { l: Math.round(L * k / f), h: Math.round(H * k / f) }));
      if (t !== tour || !el) return;
      const v = new DataView(b.buffer, b.byteOffset), n = (i: number) => v.getInt32(i * 4, true), w = n(0), hh = n(1);
      const sx = (n(4) - e.x) / k, sy = (n(5) - e.y) / k, m = 14, d = $('#desk').getBoundingClientRect(), [g, dr, ht, bas] = [d.left + m, d.right - L - m, d.top + m, d.bottom - H - 12];
      const coins = [{ x: dr, y: ht }, { x: g, y: ht }, { x: dr, y: bas }, { x: g, y: bas }].map(c => ({ ...c, w: L, h: H }));
      place = coin(place, coins, sx, sy, L / f / 2 + 8, H / f / 2 + 8);
      el.style.left = coins[place].x + 'px'; el.style.top = coins[place].y + 'px';
      if (tampon.width !== w || tampon.height !== hh) { tampon.width = w; tampon.height = hh; }
      tampon.getContext('2d')!.putImageData(new ImageData(new Uint8ClampedArray(b.buffer, b.byteOffset + 24, w * hh * 4), w, hh), 0, 0);
      cv.width = Math.round(L * k); cv.height = Math.round(H * k);
      x.imageSmoothingQuality = 'high'; x.drawImage(tampon, 0, 0, cv.width, cv.height);
      // La souris n'est pas dans l'image : un repère la remplace.
      const px = n(2) * cv.width / w, py = n(3) * cv.height / hh;
      for (const [c, g] of [['#000', 5], ['#fff', 2.5]] as [string, number][]) { x.strokeStyle = c; x.lineWidth = g * k; x.beginPath(); x.arc(px, py, 11 * k, 0, 7); x.stroke(); }
    } catch { await new Promise(r => setTimeout(r, 1000)); }
    await new Promise(r => setTimeout(r, 40));
  }
}
function fermer(): void { tour++; el?.remove(); el = null; }
function ouvrir(): void {
  if (!el) {
    el = h('div', '', '<canvas></canvas><div><button data-m aria-label="Réduire">−</button><b></b><button data-p aria-label="Agrandir">+</button><button data-x aria-label="Fermer la loupe">✕</button></div>');
    el.id = 'loupe'; el.setAttribute('role', 'region'); el.setAttribute('aria-label', 'Loupe');
    el.onclick = e => {
      const d = (e.target as HTMLElement).dataset, i = FORCES.indexOf(S.loupe);
      if ('x' in d) setLoupe(0); else if ('p' in d) setLoupe(FORCES[Math.min(FORCES.length - 1, i + 1)]); else if ('m' in d) setLoupe(FORCES[Math.max(0, i - 1)]);
    };
    document.body.append(el); void boucle(++tour);
  }
  $('b', el).textContent = `× ${S.loupe}`;
}
/** Agrandissement (0 : fermée). */
export function setLoupe(f: number): void { S.loupe = f; saveS(); if (f) ouvrir(); else fermer(); refreshApp('settings'); }
export async function initLoupe(): Promise<void> { if (S.loupe && inTauri() && await isSession()) ouvrir(); }
