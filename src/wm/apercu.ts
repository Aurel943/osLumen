/** Aperçu d'une fenêtre : copie figée et réduite de son contenu (barre des tâches, vue des tâches, Alt + Q). */
import { $$, h } from '../core/dom';
import { ico } from './wm';
import type { Win } from './types';

/** Au-delà, copier le contenu ferait saccader l'ouverture : l'icône suffit. */
const MAX_NODES = 3500;

/** Taille réduite pour tenir dans lw × lh, sans agrandir. */
export function reduire(w: number, hh: number, lw: number, lh: number): { k: number; w: number; h: number } {
  const k = Math.min(1, lw / w, lh / hh);
  return { k, w: Math.round(w * k), h: Math.round(hh * k) };
}

/** Pose dans `host` l'aperçu de la fenêtre, d'au plus lw × lh pixels. */
export function poserApercu(host: HTMLElement, w: Win, lw: number, lh: number): void {
  const st = w.el.style, box = w.el.parentElement!;
  // Fenêtre d'un autre bureau : non affichée, donc non mesurable ; sa taille écrite suffit.
  const W = w.max ? box.clientWidth : w.el.offsetWidth || parseFloat(st.width) || 400, H = w.max ? box.clientHeight : w.el.offsetHeight || parseFloat(st.height) || 300;
  const r = reduire(W, H, lw, lh), out = h('div', 'apc');
  Object.assign(out.style, { width: r.w + 'px', height: r.h + 'px' });
  out.setAttribute('aria-hidden', 'true');
  host.append(out);
  if (w.el.getElementsByTagName('*').length > MAX_NODES) { out.classList.add('vide'); out.innerHTML = ico(w.app, 40); return; }
  const c = h('div', 'apc-w');
  Object.assign(c.style, { width: W + 'px', height: H + 'px', transform: `scale(${r.k})` });
  c.inert = true;
  const src = [w.el.querySelector('.tb')!, w.body], paires: [HTMLElement, HTMLElement][] = [];
  for (const s of src) {
    const n = s.cloneNode(true) as HTMLElement, a = [s, ...$$('*', s)] as HTMLElement[], b = [n, ...$$('*', n)] as HTMLElement[];
    a.forEach((x, i) => {
      const y = b[i], t = x.tagName;
      if (x.scrollTop || x.scrollLeft) paires.push([x, y]);
      // Noms et identifiants : une copie ne doit ni décocher l'original, ni être trouvée à sa place.
      for (const at of ['id', 'name', 'for', 'autofocus', 'tabindex']) y.removeAttribute(at);
      if (t === 'CANVAS' || t === 'VIDEO') {
        const g = x as HTMLCanvasElement | HTMLVideoElement, cv = document.createElement('canvas'), gw = 'videoWidth' in g ? g.videoWidth : g.width, gh = 'videoHeight' in g ? g.videoHeight : g.height;
        const k = Math.min(1, 480 / Math.max(1, gw));
        cv.width = Math.max(1, Math.round(gw * k)); cv.height = Math.max(1, Math.round(gh * k)); cv.className = x.className; cv.style.cssText = x.style.cssText;
        Object.assign(cv.style, { width: x.offsetWidth + 'px', height: x.offsetHeight + 'px' });
        try { cv.getContext('2d')!.drawImage(g, 0, 0, cv.width, cv.height); } catch { /* pas encore d'image */ }
        y.replaceWith(cv);
      } else if (t === 'IFRAME' || t === 'AUDIO') y.replaceWith(h('div'));
    });
    c.append(n);
  }
  out.append(c);
  for (const [x, y] of paires) { y.scrollTop = x.scrollTop; y.scrollLeft = x.scrollLeft; }
}
