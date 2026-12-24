/** Choix d'une partie de l'écran sur une image figée : une zone glissée à la souris, ou une fenêtre cliquée. */
import './decoupe.css';
import { $, h } from '../core/dom';
import type { Rect } from '../wm/snap';

/** Rectangle entre deux points, sans sortir de l'écran. */
export function entre(x1: number, y1: number, x2: number, y2: number, w: number, hh: number): Rect {
  const c = (v: number, m: number) => Math.max(0, Math.min(m, v)), [a, b, d, e] = [c(x1, w), c(y1, hh), c(x2, w), c(y2, hh)];
  return { x: Math.min(a, d), y: Math.min(b, e), w: Math.abs(a - d), h: Math.abs(b - e) };
}
/** Première fenêtre sous la souris, de la plus haute à la plus basse, coupée au bord de l'écran. */
export function sous(l: Rect[], x: number, y: number, w: number, hh: number): Rect | null {
  const r = l.find(r => x >= r.x && x < r.x + r.w && y >= r.y && y < r.y + r.h);
  return r ? entre(r.x, r.y, r.x + r.w, r.y + r.h, w, hh) : null;
}

/** Montre l'image sur tout l'écran ; renvoie la partie choisie (en pixels de la page), ou null si la personne annule. */
export function decouper(img: HTMLCanvasElement, fenetres: Rect[]): Promise<Rect | null> {
  return new Promise(ok => {
    const o = h('div', '', `<div class="dc-v"></div><p>${fenetres.length ? 'Glissez pour choisir une zone, ou cliquez sur une fenêtre.' : 'Glissez pour choisir une zone.'} Entrée : tout l’écran · Échap : annuler</p>`);
    o.id = 'decoupe'; o.tabIndex = -1; o.setAttribute('role', 'dialog'); o.setAttribute('aria-label', 'Choisir la partie de l’écran à capturer');
    o.prepend(img);
    const v = $('.dc-v', o); v.hidden = true;
    let dep: [number, number] | null = null, choix: Rect | null = null, glisse = false;
    const [W, H] = [innerWidth, innerHeight], k = img.width / W;
    const montrer = (r: Rect | null) => {
      choix = r; v.hidden = !r; o.classList.toggle('vise', !!r); if (!r) return;
      Object.assign(v.style, { left: r.x + 'px', top: r.y + 'px', width: r.w + 'px', height: r.h + 'px' });
      v.dataset.t = `${Math.round(r.w * k)} × ${Math.round(r.h * k)}`; v.classList.toggle('bas', r.y < 26);
    };
    const fin = (r: Rect | null) => { document.removeEventListener('keydown', touche, true); o.remove(); ok(r); };
    const touche = (e: KeyboardEvent) => {
      e.stopPropagation(); e.preventDefault();
      if (e.key === 'Escape') fin(null); else if (e.key === 'Enter') fin({ x: 0, y: 0, w: W, h: H });
    };
    o.onpointerdown = e => { if (e.button === 2) { fin(null); return; } if (e.button) return; dep = [e.clientX, e.clientY]; glisse = false; o.setPointerCapture(e.pointerId); };
    o.onpointermove = e => {
      if (!dep) { montrer(sous(fenetres, e.clientX, e.clientY, W, H)); return; }
      glisse ||= Math.hypot(e.clientX - dep[0], e.clientY - dep[1]) > 4;
      if (glisse) montrer(entre(dep[0], dep[1], e.clientX, e.clientY, W, H));
    };
    o.onpointerup = e => { if (!dep) return; if (!glisse) montrer(sous(fenetres, e.clientX, e.clientY, W, H)); dep = null; if (choix && choix.w >= 3 && choix.h >= 3) fin(choix); else montrer(null); };
    o.oncontextmenu = e => e.preventDefault();
    document.addEventListener('keydown', touche, true);
    document.body.append(o); o.focus();
  });
}
