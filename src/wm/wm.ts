import { $, $$, h } from '../core/dom';
import { emit, on } from '../core/bus';
import { tile } from '../core/glyphs';
import type { AppDef, Win } from './types';

export type { AppDef, Win } from './types';

let APPS: Record<string, AppDef> = {};
/** Enregistre le catalogue d'applis (appelé une fois au démarrage). */
export const setApps = (a: Record<string, AppDef>): void => { APPS = a; };
export const getApps = (): Record<string, AppDef> => APPS;
/** Icône d'une appli à la taille s (px). */
export const ico = (a: string, s: number): string => tile(APPS[a].c, APPS[a].g, s);

/** Fenêtres ouvertes, par identifiant. */
export const W: Record<string, Win> = {};
let Z = 20, seq = 0, active: Win | null = null;
let wins: HTMLElement;

export const getActive = (): Win | null => active;
export const winsOf = (app: string): Win[] => Object.values(W).filter(w => w.app === app);

/** Branche le gestionnaire sur son conteneur (#wins par défaut). */
export function initWM(container: HTMLElement = $('#wins')): void {
  wins = container;
  on('fs:changed', () => Object.values(W).forEach(w => w.refresh && w.refresh()));
}

/** Pour les tests : ferme tout sans animation et remet les compteurs à zéro. */
export function resetWM(): void {
  Object.values(W).forEach(w => { w.el.remove(); delete W[w.id]; });
  Z = 20; seq = 0; active = null;
}

/** Ouvre l'appli (ou ramène sa fenêtre si elle est unique) et renvoie la fenêtre. */
export function openApp(app: string, arg?: unknown): Win | undefined {
  const A = APPS[app]; if (!A) return;
  if (A.launch?.(arg)) return;
  emit('wm:opening');
  if (A.single) { const ex = Object.values(W).find(w => w.app === app); if (ex) { restore(ex); return ex; } }
  const id = 'w' + (++seq);
  const el = h('div', 'win', `<div class="tb">${ico(app, 18)}<span class="tt"></span><button class="b-min" aria-label="Réduire"><svg viewBox="0 0 12 12"><path d="M1.5 6h9"/></svg></button><button class="b-max" aria-label="Agrandir"><svg viewBox="0 0 12 12"><rect x="1.5" y="1.5" width="9" height="9" rx="1.5"/></svg></button><button class="b-x" aria-label="Fermer"><svg viewBox="0 0 12 12"><path d="M2 2l8 8M10 2l-8 8"/></svg></button></div><div class="bd"></div><i class="rz e"></i><i class="rz s"></i><i class="rz se"></i>`);
  const dw = wins.clientWidth, dh = wins.clientHeight;
  const ww = Math.min(A.w, dw - 16), wh = Math.min(A.h, dh - 16), k = seq % 6;
  const x = Math.max(8, Math.min(dw - ww - 8, (dw - ww) / 2 + (k - 2.5) * 30)), y = Math.max(8, Math.min(dh - wh - 8, (dh - wh) / 2 + (k - 2.5) * 26));
  Object.assign(el.style, { left: x + 'px', top: y + 'px', width: ww + 'px', height: wh + 'px' });
  const w: Win = { id, app, el, body: $('.bd', el), max: false, title(t) { $('.tt', el).textContent = t; } };
  w.title(A.n); W[id] = w; wins.append(el);
  el.addEventListener('pointerdown', () => focus(w), true);
  $('.b-x', el).onclick = () => close(w);
  $('.b-min', el).onclick = () => minimize(w);
  $('.b-max', el).onclick = () => toggleMax(w);
  $('.tb', el).addEventListener('dblclick', e => { if (!(e.target as Element).closest('button')) toggleMax(w); });
  dragWin(w); resizeWin(w);
  if (innerWidth < 700) toggleMax(w);
  focus(w);
  try { A.init(w, arg); } catch (err) { w.body.textContent = 'Erreur : ' + (err as Error).message; }
  emit('wm:change');
  return w;
}

const isMin = (w: Win): boolean => w.el.classList.contains('min');

/** Fenêtre visible la plus haute, ou null. */
export function topWin(): Win | null {
  return Object.values(W).filter(w => !isMin(w)).sort((a, b) => +b.el.style.zIndex - +a.el.style.zIndex)[0] || null;
}
export function focus(w: Win): void {
  if (active === w && w.el.style.zIndex === String(Z)) return;
  w.el.style.zIndex = String(++Z); active = w;
  Object.values(W).forEach(o => o.el.classList.toggle('act', o === w));
  emit('wm:change');
}
export function minimize(w: Win): void {
  w.el.classList.add('min'); w.el.classList.remove('act');
  if (active === w) { active = null; const t = topWin(); if (t) focus(t); else emit('wm:change'); }
}
export function restore(w: Win): void { w.el.classList.remove('min'); focus(w); }
export function toggleMax(w: Win): void { w.max = !w.max; w.el.classList.toggle('max', w.max); w.onresize && w.onresize(); }
export function close(w: Win): void {
  if (w.canClose && !w.canClose()) return;
  w.onclose && w.onclose();
  w.el.classList.add('closing'); setTimeout(() => w.el.remove(), 160);
  delete W[w.id]; if (active === w) { active = null; const t = topWin(); if (t) focus(t); }
  emit('wm:change');
}
/** Relance le rendu des fenêtres d'une appli (ex. Paramètres après un changement de thème). */
export function refreshApp(app: string): void { winsOf(app).forEach(w => w.refresh && w.refresh()); }

type Snap = 'l' | 'r' | 'm' | null;

/** Ancre la fenêtre sur la moitié gauche ou droite de l'écran (sa taille d'avant est gardée). */
export function snapHalf(w: Win, side: 'l' | 'r'): void {
  const el = w.el, r = wins.getBoundingClientRect();
  if (w.max) { w.max = false; el.classList.remove('max'); }
  w.prev = w.prev || { w: el.style.width, h: el.style.height };
  Object.assign(el.style, { left: side === 'l' ? '0px' : r.width / 2 + 'px', top: '0px', width: r.width / 2 + 'px', height: r.height + 'px' });
  w.half = true; w.onresize && w.onresize();
}
function showSnap(s: Snap): void {
  const p = $('#snap'); if (!s) { p.hidden = true; return; }
  p.hidden = false;
  const R = { l: [0, 0, '50%', '100%'], r: ['50%', 0, '50%', '100%'], m: [0, 0, '100%', '100%'] }[s];
  Object.assign(p.style, { left: R[0], top: R[1], width: R[2], height: R[3] }); p.style.zIndex = String(Z + 1);
}

/** Déplacement par la barre de titre, avec ancrage à gauche, à droite ou en haut (agrandir). */
function dragWin(w: Win): void {
  const tb = $('.tb', w.el);
  tb.addEventListener('pointerdown', e => {
    if ((e.target as Element).closest('button') || e.button !== 0) return;
    const el = w.el, r = wins.getBoundingClientRect(), sx = e.clientX, sy = e.clientY;
    let ox = el.offsetLeft, oy = el.offsetTop, moved = false, snap: Snap = null;
    tb.setPointerCapture(e.pointerId);
    const mv = (ev: PointerEvent) => {
      const dx = ev.clientX - sx, dy = ev.clientY - sy;
      if (!moved && Math.abs(dx) + Math.abs(dy) < 5) return;
      if (!moved) {
        moved = true; el.classList.add('drag');
        if (w.max) { const fr = (sx - r.left) / r.width; w.max = false; el.classList.remove('max'); ox = sx - r.left - fr * el.offsetWidth; oy = 0; }
      }
      el.style.left = (ox + dx) + 'px'; el.style.top = Math.max(0, Math.min(r.height - 38, oy + dy)) + 'px';
      const px = ev.clientX - r.left, py = ev.clientY - r.top;
      snap = px < 8 ? 'l' : px > r.width - 8 ? 'r' : py < 6 ? 'm' : null; showSnap(snap);
    };
    const up = () => {
      tb.removeEventListener('pointermove', mv); tb.removeEventListener('pointerup', up); tb.removeEventListener('pointercancel', up);
      el.classList.remove('drag'); showSnap(null);
      if (snap === 'm') { if (!w.max) toggleMax(w); }
      else if (snap) snapHalf(w, snap); else if (moved && w.half && w.prev) {
        w.half = false; Object.assign(el.style, { width: w.prev.w, height: w.prev.h }); w.prev = null; w.onresize && w.onresize();
      }
    };
    tb.addEventListener('pointermove', mv); tb.addEventListener('pointerup', up); tb.addEventListener('pointercancel', up);
  });
}

/** Redimensionnement par les poignées droite, bas et coin. */
function resizeWin(w: Win): void {
  $$('.rz', w.el).forEach(hd => hd.addEventListener('pointerdown', e => {
    if (w.max) return;
    e.preventDefault(); e.stopPropagation(); hd.setPointerCapture(e.pointerId); focus(w);
    const el = w.el, sx = e.clientX, sy = e.clientY, sw = el.offsetWidth, sh = el.offsetHeight, c = hd.classList;
    const mv = (ev: PointerEvent) => {
      if (!c.contains('s')) el.style.width = Math.max(280, sw + ev.clientX - sx) + 'px';
      if (!c.contains('e')) el.style.height = Math.max(200, sh + ev.clientY - sy) + 'px';
      w.half = false; w.prev = null; w.onresize && w.onresize();
    };
    const up = () => { hd.removeEventListener('pointermove', mv); hd.removeEventListener('pointerup', up); };
    hd.addEventListener('pointermove', mv); hd.addEventListener('pointerup', up);
  }));
}
