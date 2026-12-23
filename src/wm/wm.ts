import { $, $$, h } from '../core/dom';
import { emit, on } from '../core/bus';
import { tile } from '../core/glyphs';
import type { AppDef, Win } from './types';
import { LAYOUTS, ZONE_NAMES, nextZone, zoneAt, zoneRect, type Zone } from './snap';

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
/** Bureaux virtuels : celui qui est affiché, et leur nombre. */
let desk = 0, deskN = 1;

export const getActive = (): Win | null => active;
export const winsOf = (app: string): Win[] => Object.values(W).filter(w => w.app === app);

// ---------------------------------------------------------------- bureaux virtuels

export const curDesk = (): number => desk;
export const deskCount = (): number => deskN;
export const onDesk = (w: Win, d = desk): boolean => (w.desk ?? 0) === d;
/** Fenêtres du bureau affiché (ou du bureau d). */
export const deskWins = (d = desk): Win[] => Object.values(W).filter(w => onDesk(w, d));

/** Seules les fenêtres du bureau affiché sont visibles. */
function showDesk(): void { Object.values(W).forEach(w => w.el.classList.toggle('away', !onDesk(w))); }

/** Le bureau actif change : le clavier va à la fenêtre la plus haute du nouveau bureau. */
function refocus(): void {
  if (active && onDesk(active) && !isMin(active)) { emit('wm:change'); return; }
  active = null; Object.values(W).forEach(o => o.el.classList.remove('act'));
  const t = topWin(); if (t) focus(t); else emit('wm:change');
}

/** Affiche le bureau n (de 0 à deskCount() − 1). */
export function switchDesk(n: number): void {
  n = Math.max(0, Math.min(deskN - 1, n));
  if (n === desk) return;
  hideFlyout(); desk = n; showDesk(); refocus(); emit('desk');
}

/** Ajoute un bureau à la fin ; renvoie son numéro. */
export function addDesk(): number { deskN++; emit('desk'); return deskN - 1; }

/** Garantit au moins n bureaux (session rouverte). */
export function ensureDesks(n: number): void { if (n > deskN) { deskN = n; emit('desk'); } }

/** Supprime le bureau n : ses fenêtres rejoignent le bureau voisin (celui d'avant, ou le suivant pour le premier). */
export function removeDesk(n: number): void {
  if (deskN <= 1 || n < 0 || n >= deskN) return;
  for (const w of Object.values(W)) { const d = w.desk ?? 0; if (d === n) w.desk = Math.max(0, n - 1); else if (d > n) w.desk = d - 1; }
  deskN--;
  if (desk > n || desk >= deskN) desk = Math.max(0, desk - 1);
  emit('desk:removed', n);
  showDesk(); refocus(); emit('desk');
}

/** Envoie la fenêtre sur le bureau n (créé s'il n'existe pas encore). */
export function moveToDesk(w: Win, n: number): void {
  ensureDesks(n + 1);
  w.desk = n; showDesk(); refocus(); emit('desk');
}

/** Branche le gestionnaire sur son conteneur (#wins par défaut). */
export function initWM(container: HTMLElement = $('#wins')): void {
  wins = container;
  on('fs:changed', () => Object.values(W).forEach(w => w.refresh && w.refresh()));
}

/** Pour les tests : ferme tout sans animation et remet les compteurs à zéro. */
export function resetWM(): void {
  Object.values(W).forEach(w => { w.el.remove(); delete W[w.id]; });
  Z = 20; seq = 0; active = null; desk = 0; deskN = 1;
}

/** Ouvre l'appli (ou ramène sa fenêtre si elle est unique) et renvoie la fenêtre. */
export function openApp(app: string, arg?: unknown): Win | undefined {
  const A = APPS[app]; if (!A) return;
  if (A.launch?.(arg)) return;
  emit('wm:opening');
  if (A.single) { const ex = Object.values(W).find(w => w.app === app); if (ex) { restore(ex); if (arg !== undefined) ex.reopen?.(arg); return ex; } }
  const id = 'w' + (++seq);
  const el = h('div', 'win', `<div class="tb">${ico(app, 18)}<span class="tt"></span><button class="b-min" aria-label="Réduire"><svg viewBox="0 0 12 12"><path d="M1.5 6h9"/></svg></button><button class="b-max" aria-label="Agrandir"><svg viewBox="0 0 12 12"><rect x="1.5" y="1.5" width="9" height="9" rx="1.5"/></svg></button><button class="b-x" aria-label="Fermer"><svg viewBox="0 0 12 12"><path d="M2 2l8 8M10 2l-8 8"/></svg></button></div><div class="bd"></div><i class="rz e"></i><i class="rz s"></i><i class="rz se"></i>`);
  const dw = wins.clientWidth, dh = wins.clientHeight;
  const ww = Math.min(A.w, dw - 16), wh = Math.min(A.h, dh - 16), k = seq % 6;
  const x = Math.max(8, Math.min(dw - ww - 8, (dw - ww) / 2 + (k - 2.5) * 30)), y = Math.max(8, Math.min(dh - wh - 8, (dh - wh) / 2 + (k - 2.5) * 26));
  Object.assign(el.style, { left: x + 'px', top: y + 'px', width: ww + 'px', height: wh + 'px' });
  const w: Win = { id, app, el, body: $('.bd', el), max: false, arg, desk, title(t) { $('.tt', el).textContent = t; el.setAttribute('aria-label', t); } };
  el.setAttribute('role', 'dialog');
  w.title(A.n); W[id] = w; wins.append(el);
  el.addEventListener('pointerdown', () => focus(w), true);
  $('.b-x', el).onclick = () => close(w);
  $('.b-min', el).onclick = () => minimize(w);
  $('.b-max', el).onclick = () => toggleMax(w);
  $('.tb', el).addEventListener('dblclick', e => { if (!(e.target as Element).closest('button')) toggleMax(w); });
  dragWin(w); resizeWin(w); layoutFlyout(w);
  if (innerWidth < 700) toggleMax(w);
  focus(w);
  try { A.init(w, arg); } catch (err) { w.body.textContent = 'Erreur : ' + (err as Error).message; }
  emit('wm:change');
  return w;
}

export const isMin = (w: Win): boolean => w.el.classList.contains('min');

/** Fenêtre visible la plus haute du bureau affiché, ou null. */
export function topWin(): Win | null {
  return deskWins().filter(w => !isMin(w)).sort((a, b) => +b.el.style.zIndex - +a.el.style.zIndex)[0] || null;
}
export function focus(w: Win): void {
  // Fenêtre d'un autre bureau (barre des tâches, recherche, appli unique) : on va sur son bureau.
  if (!onDesk(w)) { hideFlyout(); desk = w.desk ?? 0; showDesk(); emit('desk'); }
  if (active === w && w.el.style.zIndex === String(Z)) return;
  w.el.style.zIndex = String(++Z); active = w;
  Object.values(W).forEach(o => o.el.classList.toggle('act', o === w));
  emit('wm:change');
}
/** Session Lumen OS : la fenêtre suivante peut être celle d'une autre appli ; renvoie vrai si elle a été choisie. */
let suivante: (t: Win | null) => boolean = () => false;
export const setNext = (f: (t: Win | null) => boolean): void => { suivante = f; };
/** Donne le clavier à la fenêtre du dessous, après une fermeture ou une réduction. */
function focusNext(): void { const t = topWin(); if (!suivante(t) && t) focus(t); }
/** Une autre appli a pris le clavier : plus de fenêtre active dans Lumen. */
export function blurActive(): void {
  if (!active) return;
  active.el.classList.remove('act'); active = null; emit('wm:change');
}
export function minimize(w: Win): void {
  w.el.classList.add('min'); w.el.classList.remove('act');
  if (active === w) { active = null; focusNext(); emit('wm:change'); }
}
export function restore(w: Win): void { w.el.classList.remove('min'); focus(w); }
export function toggleMax(w: Win): void { hideFlyout(); w.max = !w.max; w.el.classList.toggle('max', w.max); w.onresize && w.onresize(); emit('wm:change'); }
export function close(w: Win): void {
  if (w.canClose && !w.canClose()) return;
  hideFlyout();
  w.onclose && w.onclose();
  w.el.classList.add('closing'); setTimeout(() => w.el.remove(), 160);
  delete W[w.id]; if (active === w) { active = null; focusNext(); }
  emit('wm:change');
}
/** Relance le rendu des fenêtres d'une appli (ex. Paramètres après un changement de thème). */
export function refreshApp(app: string): void { winsOf(app).forEach(w => w.refresh && w.refresh()); }

/** Ancre la fenêtre sur une zone de l'écran (moitié, quart, tiers…) ; sa taille d'avant est gardée. */
export function snapTo(w: Win, z: Zone): void {
  if (z === 'm') { if (!w.max) toggleMax(w); return; }
  const el = w.el, R = zoneRect(z, wins.clientWidth, wins.clientHeight);
  if (w.max) { w.max = false; el.classList.remove('max'); }
  w.prev = w.prev || { w: el.style.width, h: el.style.height };
  Object.assign(el.style, { left: R.x + 'px', top: R.y + 'px', width: R.w + 'px', height: R.h + 'px' });
  w.snap = z; w.onresize && w.onresize(); emit('wm:change');
}
/** Ancre sur la moitié gauche ou droite (ancien nom, gardé pour les autres modules). */
export const snapHalf = (w: Win, side: 'l' | 'r'): void => snapTo(w, side);

/** Décroche une fenêtre ancrée et lui rend sa taille d'avant, sans sortir du bureau. */
export function unsnap(w: Win): void {
  if (!w.snap) return;
  const el = w.el;
  w.snap = null;
  if (w.prev) Object.assign(el.style, { width: w.prev.w, height: w.prev.h });
  w.prev = null;
  el.style.left = Math.max(0, Math.min(wins.clientWidth - el.offsetWidth, el.offsetLeft)) + 'px';
  el.style.top = Math.max(0, Math.min(wins.clientHeight - el.offsetHeight, el.offsetTop)) + 'px';
  w.onresize && w.onresize(); emit('wm:change');
}

/** Ctrl + Alt + flèche : moitiés, puis quarts avec haut et bas ; bas sans ancrage réduit la fenêtre. */
export function snapKey(dir: 'left' | 'right' | 'up' | 'down'): void {
  const w = active;
  if (!w || isMin(w)) return;
  const z = nextZone(w.snap ?? null, w.max, dir);
  if (z === 'min') minimize(w);
  else if (z === 'restore') { if (w.max) toggleMax(w); else unsnap(w); }
  else snapTo(w, z);
}

/** Réapplique l'ancrage quand l'écran change de taille. */
export function reflow(): void { Object.values(W).forEach(w => { if (w.snap) snapTo(w, w.snap); }); }

/** Aperçu de la zone d'ancrage visée ; null pour le retirer. */
export function showSnap(z: Zone | null): void {
  const p = $('#snap'); if (!z) { p.hidden = true; return; }
  const R = zoneRect(z, 100, 100);
  p.hidden = false;
  Object.assign(p.style, { left: R.x + '%', top: R.y + '%', width: R.w + '%', height: R.h + '%' }); p.style.zIndex = String(Z + 1);
}

let fly: HTMLElement | null = null, flyTimer = 0, flyHide = 0;
function hideFlyout(): void { clearTimeout(flyTimer); fly?.remove(); fly = null; }

/** Menu des dispositions (moitiés, deux tiers, tiers, quarts) pour la fenêtre w, sous son bouton Agrandir. */
export function showLayouts(w: Win): void {
  if (isMin(w)) return;
  const b = $('.b-max', w.el), r = b.getBoundingClientRect();
  layoutsAt(r.left + r.width / 2, r.bottom + 4, z => { snapTo(w, z); focus(w); }, () => b.focus());
}
/** Le même menu, centré sur x et ouvert sous y ; `choisir` reçoit la zone voulue. */
export function layoutsAt(x: number, y: number, choisir: (z: Zone) => void, annuler?: () => void): void {
  hideFlyout();
  const f = h('div', 'snapfly', LAYOUTS.map(g => `<div class="sf-scr">${g.map(z => {
    const R = zoneRect(z, 100, 100);
    return `<button data-z="${z}" title="${ZONE_NAMES[z]}" aria-label="${ZONE_NAMES[z]}" style="left:${R.x}%;top:${R.y}%;width:${R.w}%;height:${R.h}%"></button>`;
  }).join('')}</div>`).join(''));
  f.setAttribute('role', 'menu'); f.setAttribute('aria-label', 'Dispositions');
  document.body.append(f);
  f.style.left = Math.max(6, Math.min(innerWidth - f.offsetWidth - 6, x - f.offsetWidth / 2)) + 'px';
  f.style.top = Math.max(0, y) + 'px';
  f.onclick = e => { const z = (e.target as Element).closest<HTMLElement>('[data-z]')?.dataset.z as Zone | undefined; if (z) { hideFlyout(); choisir(z); } };
  f.onpointerenter = () => clearTimeout(flyHide);
  f.onpointerleave = () => { flyHide = window.setTimeout(hideFlyout, 250); };
  f.onkeydown = e => { if (e.key === 'Escape') { e.stopPropagation(); hideFlyout(); annuler?.(); } };
  fly = f;
  $<HTMLElement>('button', f).focus({ preventScroll: true });
}

/** Le menu des dispositions s'ouvre au survol prolongé du bouton Agrandir. */
function layoutFlyout(w: Win): void {
  const b = $('.b-max', w.el);
  b.addEventListener('pointerenter', e => {
    if (e.pointerType === 'touch') return;
    clearTimeout(flyHide); flyTimer = window.setTimeout(() => showLayouts(w), 450);
  });
  b.addEventListener('pointerleave', () => { clearTimeout(flyTimer); flyHide = window.setTimeout(hideFlyout, 250); });
  b.addEventListener('pointerdown', hideFlyout);
}

/** Déplacement par la barre de titre, avec ancrage à gauche, à droite ou en haut (agrandir). */
function dragWin(w: Win): void {
  const tb = $('.tb', w.el);
  tb.addEventListener('pointerdown', e => {
    if ((e.target as Element).closest('button') || e.button !== 0) return;
    const el = w.el, r = wins.getBoundingClientRect(), sx = e.clientX, sy = e.clientY;
    let ox = el.offsetLeft, oy = el.offsetTop, moved = false, snap: Zone | null = null;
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
      snap = zoneAt(px, py, r.width, r.height); showSnap(snap);
    };
    const up = () => {
      tb.removeEventListener('pointermove', mv); tb.removeEventListener('pointerup', up); tb.removeEventListener('pointercancel', up);
      el.classList.remove('drag'); showSnap(null);
      if (snap) snapTo(w, snap);
      else if (moved && w.snap && w.prev) {
        w.snap = null; Object.assign(el.style, { width: w.prev.w, height: w.prev.h }); w.prev = null; w.onresize && w.onresize(); emit('wm:change');
      } else if (moved) emit('wm:change');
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
      w.snap = null; w.prev = null; w.onresize && w.onresize();
    };
    const up = () => { hd.removeEventListener('pointermove', mv); hd.removeEventListener('pointerup', up); emit('wm:change'); };
    hd.addEventListener('pointermove', mv); hd.addEventListener('pointerup', up);
  }));
}
