/** Sélection au rectangle : clic gauche dans le vide, puis glisser autour des éléments. */
import { h } from '../core/dom';

interface Lasso<T> {
  /** Appelé quand le rectangle commence ; la fonction renvoyée donne ce qu'il touche (voir `mesures`). */
  viser: () => (b: Boite) => T[];
  /** Le rectangle a commencé ; `ajouter` : Ctrl ou Maj est tenue, la sélection d'avant reste. */
  debut: (ajouter: boolean) => void;
  /** Éléments touchés, à chaque changement. */
  choisir: (touches: T[]) => void;
}

export interface Boite { l: number; t: number; r: number; b: number }
export const touche = (a: Boite, b: Boite): boolean => a.l < b.r && a.r > b.l && a.t < b.b && a.b > b.t;

/** Pour `viser` : éléments présents dans la page. Leurs places sont mesurées une fois : le rectangle suit la souris sans recalcul de la page. */
export function mesures(zone: HTMLElement, l: HTMLElement[]): (b: Boite) => HTMLElement[] {
  const z = zone.getBoundingClientRect(), dx = zone.scrollLeft - z.left, dy = zone.scrollTop - z.top;
  const places = l.map((el): [HTMLElement, Boite] => { const r = el.getBoundingClientRect(); return [el, { l: r.left + dx, t: r.top + dy, r: r.right + dx, b: r.bottom + dy }]; });
  return b => places.filter(([, p]) => touche(b, p)).map(([el]) => el);
}

/** À appeler au clic dans le vide de `zone` (qui peut défiler). */
export function lasso<T>(zone: HTMLElement, e: PointerEvent, o: Lasso<T>): void {
  if (e.button !== 0) return;
  const z = zone.getBoundingClientRect(), sx = e.clientX - z.left + zone.scrollLeft, sy = e.clientY - z.top + zone.scrollTop;
  // Clic sur la barre de défilement : ce n'est pas une sélection.
  if (e.clientX > z.left + zone.clientLeft + zone.clientWidth || e.clientY > z.top + zone.clientTop + zone.clientHeight) return;
  let cadre: HTMLElement | null = null, touches: (b: Boite) => T[] = () => [], cx = e.clientX, cy = e.clientY, img = 0, avant: T[] = [];
  const dessiner = () => {
    img = 0; if (!cadre) return;
    // Près du bord, la liste défile toute seule.
    const pas = cy > z.bottom - 24 ? 12 : cy < z.top + 24 ? -12 : 0, y0 = zone.scrollTop;
    if (pas) { zone.scrollTop += pas; if (zone.scrollTop !== y0) img = requestAnimationFrame(dessiner); }
    const x = Math.max(0, Math.min(zone.scrollWidth, cx - z.left + zone.scrollLeft)), y = Math.max(0, Math.min(zone.scrollHeight, cy - z.top + zone.scrollTop));
    const b: Boite = { l: Math.min(sx, x), t: Math.min(sy, y), r: Math.max(sx, x), b: Math.max(sy, y) };
    Object.assign(cadre.style, { transform: `translate(${b.l}px,${b.t}px)`, width: b.r - b.l + 'px', height: b.b - b.t + 'px' });
    const pris = touches(b);
    if (pris.length !== avant.length || pris.some((x, i) => x !== avant[i])) { avant = pris; o.choisir(pris); }
  };
  const mv = (ev: PointerEvent) => {
    cx = ev.clientX; cy = ev.clientY;
    if (!cadre) {
      if (Math.abs(cx - e.clientX) + Math.abs(cy - e.clientY) < 5) return;
      cadre = h('div', 'lasso'); zone.append(cadre);
      touches = o.viser();
      o.debut(e.ctrlKey || e.metaKey || e.shiftKey);
    }
    if (!img) img = requestAnimationFrame(dessiner);
  };
  const up = () => {
    removeEventListener('pointermove', mv); removeEventListener('pointerup', up); removeEventListener('pointercancel', up);
    if (!cadre) return;
    cancelAnimationFrame(img); dessiner(); cancelAnimationFrame(img); cadre.remove(); cadre = null;
    // Le clic qui suit le relâchement ne doit pas vider la sélection.
    const avaler = (c: Event) => { c.stopPropagation(); c.preventDefault(); };
    addEventListener('click', avaler, { capture: true, once: true });
    setTimeout(() => removeEventListener('click', avaler, true));
  };
  addEventListener('pointermove', mv); addEventListener('pointerup', up); addEventListener('pointercancel', up);
}
