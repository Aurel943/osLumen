import { $, $$, h } from '../core/dom';
import { emit, on } from '../core/bus';
import { store } from '../core/store';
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
  focusNext(); if (!active) emit('wm:change');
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

/** Ajoute un bureau à la place n ; ceux d'après, et leurs fenêtres, reculent d'un rang. */
export function insertDesk(n: number): void {
  for (const w of Object.values(W)) if ((w.desk ?? 0) >= n) w.desk = (w.desk ?? 0) + 1;
  deskN++; if (desk >= n) desk++;
  emit('desk:added', n); showDesk(); emit('desk');
}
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

// ---------------------------------------------------------------- place et taille gardées d'une ouverture à l'autre

interface Place { x: number; y: number; w: number; h: number; max?: boolean }
const PLACES = 'places';
const px = (v: string): number => Math.round(parseFloat(v) || 0);
/** Garde la place d'une fenêtre pour la prochaine ouverture de l'appli (ancrée : sa taille d'avant). */
function retenir(w: Win): void {
  if (innerWidth < 700) return;
  const st = w.el.style, l = store.get<Record<string, Place>>(PLACES, {}), old = l[w.app];
  if (w.snap && !w.prev) return;
  const t: Place = w.snap
    ? { x: old?.x ?? px(st.left), y: old?.y ?? px(st.top), w: px(w.prev!.w), h: px(w.prev!.h) }
    : { x: px(st.left), y: px(st.top), w: px(st.width), h: px(st.height) };
  if (w.max) t.max = true;
  if (JSON.stringify(old) !== JSON.stringify(t)) store.set(PLACES, { ...l, [w.app]: t });
}

/** Mouvement court d'une place à l'autre : seule la carte graphique travaille, le contenu n'est mis en page qu'une fois. */
function glisser(el: HTMLElement, avant: DOMRect): void {
  if (!el.animate || document.body.classList.contains('eco') || matchMedia('(prefers-reduced-motion: reduce)').matches) return;
  const a = el.getBoundingClientRect();
  if (!a.width || !a.height || !avant.width || (a.x === avant.x && a.y === avant.y && a.width === avant.width && a.height === avant.height)) return;
  el.animate([
    { transformOrigin: '0 0', transform: `translate(${avant.x - a.x}px,${avant.y - a.y}px) scale(${avant.width / a.width},${avant.height / a.height})` },
    { transformOrigin: '0 0', transform: 'none' },
  ], { duration: 180, easing: 'cubic-bezier(.2,.8,.2,1)' });
}
/** Change la place d'une fenêtre par `f`, avec ce mouvement. */
function bouger(w: Win, f: () => void): void { const r = w.el.getBoundingClientRect(); f(); glisser(w.el, r); }

/** Rend le clavier au contenu : là où l'on écrivait, sinon à la zone principale de l'appli. */
export function focusInside(w: Win): void {
  if (w.el.contains(document.activeElement) && document.activeElement !== w.el) return;
  const f = w.foc?.isConnected && w.foc.offsetParent ? w.foc : $('.dlg input,.dlg .pri', w.el) ?? $('textarea,[tabindex="0"]', w.body);
  (f ?? w.el).focus({ preventScroll: true });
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
  const el = h('div', 'win', `<div class="tb">${ico(app, 18)}<span class="tt"></span><button class="b-min" aria-label="Réduire"><svg viewBox="0 0 12 12"><path d="M1.5 6h9"/></svg></button><button class="b-max" aria-label="Agrandir"><svg viewBox="0 0 12 12"><rect x="1.5" y="1.5" width="9" height="9" rx="1.5"/></svg></button><button class="b-x" aria-label="Fermer"><svg viewBox="0 0 12 12"><path d="M2 2l8 8M10 2l-8 8"/></svg></button></div><div class="bd"></div>${['n', 's', 'e', 'w', 'ne', 'nw', 'se', 'sw'].map(c => `<i class="rz ${c}" data-rz="${c}"></i>`).join('')}`);
  const dw = wins.clientWidth, dh = wins.clientHeight;
  // Même place que la dernière fois ; une deuxième fenêtre de l'appli se décale pour ne pas cacher la première.
  const P = innerWidth < 700 ? undefined : store.get<Record<string, Place>>(PLACES, {})[app], jumelle = winsOf(app).filter(v => onDesk(v) && !v.max && !isMin(v)).at(-1);
  const ww = Math.max(Math.min(280, dw), Math.min(P?.w || A.w, dw - 16)), wh = Math.max(Math.min(200, dh), Math.min(P?.h || A.h, dh - 16)), k = seq % 6;
  let vx = P ? P.x : (dw - ww) / 2 + (k - 2.5) * 30, vy = P ? P.y : (dh - wh) / 2 + (k - 2.5) * 26;
  if (jumelle) {
    vx = px(jumelle.el.style.left) + 28; vy = px(jumelle.el.style.top) + 28;
    if (vx + ww > dw - 8) vx = 8 + 14 * k;
    if (vy + wh > dh - 8) vy = 8 + 10 * k;
  }
  const x = Math.max(8, Math.min(dw - ww - 8, vx)), y = Math.max(8, Math.min(dh - wh - 8, vy));
  Object.assign(el.style, { left: x + 'px', top: y + 'px', width: ww + 'px', height: wh + 'px' });
  const w: Win = { id, app, el, body: $('.bd', el), max: false, arg, desk, title(t) { $('.tt', el).textContent = t; el.setAttribute('aria-label', t); } };
  el.setAttribute('role', 'dialog'); el.tabIndex = -1;
  w.title(A.n); W[id] = w; wins.append(el);
  el.addEventListener('pointerdown', () => focus(w), true);
  el.addEventListener('focusin', e => { if (e.target !== el && !(e.target as Element).closest('.tb,.dlg')) w.foc = e.target as HTMLElement; });
  // La barre de titre ne prend pas le clavier : on continue d'écrire après avoir déplacé la fenêtre.
  $('.tb', el).addEventListener('mousedown', e => { e.preventDefault(); focusInside(w); });
  $('.b-x', el).onclick = () => close(w);
  $('.b-min', el).onclick = () => minimize(w);
  $('.b-max', el).onclick = () => toggleMax(w);
  $('.tb', el).addEventListener('dblclick', e => { if (!(e.target as Element).closest('button')) toggleMax(w); });
  dragWin(w); resizeWin(w); layoutFlyout(w);
  if (innerWidth < 700 || P?.max) { w.max = true; el.classList.add('max'); }
  focus(w);
  try { A.init(w, arg); } catch (err) { w.body.textContent = 'Erreur : ' + (err as Error).message; }
  emit('wm:change');
  // Tab et les lecteurs d'écran partent de la nouvelle fenêtre, sauf si l'appli a déjà choisi un champ.
  setTimeout(() => { if (active === w && el.isConnected && !el.contains(document.activeElement)) el.focus({ preventScroll: true }); });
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
function focusNext(): void { const t = topWin(); if (!suivante(t) && t) { focus(t); focusInside(t); } }
/** Une autre appli a pris le clavier : plus de fenêtre active dans Lumen. */
export function blurActive(): void {
  if (!active) return;
  active.el.classList.remove('act'); active = null; emit('wm:change');
}
export function minimize(w: Win): void {
  if (isMin(w)) return;
  viserBarre(w);
  w.el.classList.add('min'); w.el.classList.remove('act');
  if (active === w) { active = null; focusNext(); emit('wm:change'); }
}
/** Une fenêtre réduite part vers son bouton de la barre des tâches, et en revient. */
function viserBarre(w: Win): void {
  const b = document.querySelector(`#apps [data-app="${w.app}"]:not([hidden]),#plus:not([hidden])`)?.getBoundingClientRect(), r = w.el.getBoundingClientRect();
  if (!b?.width || !r.width) return;
  w.el.style.setProperty('--mx', Math.round(b.x + b.width / 2 - r.x - r.width / 2) + 'px');
  w.el.style.setProperty('--my', Math.round(b.y + b.height / 2 - r.y - r.height / 2) + 'px');
}
export function restore(w: Win): void { w.el.classList.remove('min'); focus(w); focusInside(w); }
export function toggleMax(w: Win): void {
  hideFlyout();
  bouger(w, () => { w.max = !w.max; w.el.classList.toggle('max', w.max); });
  w.onresize && w.onresize(); retenir(w); emit('wm:change');
}
export function close(w: Win): void {
  // L'appli pose une question (texte non enregistré) : on la montre, même si la fenêtre était réduite.
  if (w.canClose && !w.canClose()) { if (isMin(w) || !onDesk(w)) restore(w); return; }
  hideFlyout(); retenir(w);
  emit('wm:closing', w); w.ferme = true;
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
  bouger(w, () => {
    if (w.max) { w.max = false; el.classList.remove('max'); }
    w.prev = w.prev || { w: el.style.width, h: el.style.height };
    Object.assign(el.style, { left: R.x + 'px', top: R.y + 'px', width: R.w + 'px', height: R.h + 'px' });
  });
  w.snap = z; w.onresize && w.onresize(); emit('wm:change');
}
/** Ancrage choisi par la personne (souris, menu, clavier) : l'autre moitié peut être proposée aux autres fenêtres. */
export function snapUser(w: Win, z: Zone): void { snapTo(w, z); if (z !== 'm') emit('wm:snapped', w.id, z); }
/** Ancre sur la moitié gauche ou droite (ancien nom, gardé pour les autres modules). */
export const snapHalf = (w: Win, side: 'l' | 'r'): void => snapTo(w, side);

/** Décroche une fenêtre ancrée et lui rend sa taille d'avant, sans sortir du bureau. */
export function unsnap(w: Win): void {
  if (!w.snap) return;
  const el = w.el;
  bouger(w, () => {
    w.snap = null;
    if (w.prev) Object.assign(el.style, { width: w.prev.w, height: w.prev.h });
    w.prev = null;
    el.style.left = Math.max(0, Math.min(wins.clientWidth - el.offsetWidth, el.offsetLeft)) + 'px';
    el.style.top = Math.max(0, Math.min(wins.clientHeight - el.offsetHeight, el.offsetTop)) + 'px';
  });
  w.onresize && w.onresize(); emit('wm:change');
}

/** Ctrl + Alt + flèche : moitiés, puis quarts avec haut et bas ; bas sans ancrage réduit la fenêtre. */
export function snapKey(dir: 'left' | 'right' | 'up' | 'down'): void {
  const w = active;
  if (!w || isMin(w)) return;
  const z = nextZone(w.snap ?? null, w.max, dir);
  if (z === 'min') minimize(w);
  else if (z === 'restore') { if (w.max) toggleMax(w); else unsnap(w); }
  else snapUser(w, z);
}

/** Écran qui change de taille : les fenêtres ancrées suivent, les autres restent à portée de souris. */
export function reflow(): void {
  const dw = wins.clientWidth, dh = wins.clientHeight;
  for (const w of Object.values(W)) {
    const st = w.el.style;
    if (w.snap) { const R = zoneRect(w.snap, dw, dh); Object.assign(st, { left: R.x + 'px', top: R.y + 'px', width: R.w + 'px', height: R.h + 'px' }); }
    else {
      const ww = Math.min(px(st.width), dw), wh = Math.min(px(st.height), dh);
      Object.assign(st, { width: ww + 'px', height: wh + 'px', left: Math.max(0, Math.min(px(st.left), dw - ww)) + 'px', top: Math.max(0, Math.min(px(st.top), dh - wh)) + 'px' });
    }
    w.onresize && w.onresize();
  }
  emit('wm:change');
}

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
  layoutsAt(r.left + r.width / 2, r.bottom + 4, z => { snapUser(w, z); focus(w); focusInside(w); }, () => b.focus());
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

/** Regroupe les appels : `f` tourne au plus une fois par image affichée ; `fin` l'exécute tout de suite s'il attendait. */
function parImage(f: () => void): { demander(): void; fin(): void; oublier(): void } {
  let n = 0;
  return {
    demander() { if (!n) n = requestAnimationFrame(() => { n = 0; f(); }); },
    fin() { if (n) { cancelAnimationFrame(n); n = 0; f(); } },
    oublier() { cancelAnimationFrame(n); n = 0; },
  };
}

/** Déplacement par la barre de titre, avec ancrage sur les bords ; Échap remet la fenêtre où elle était. */
function dragWin(w: Win): void {
  const tb = $('.tb', w.el);
  tb.addEventListener('pointerdown', e => {
    if ((e.target as Element).closest('button') || e.button !== 0) return;
    const el = w.el, r = wins.getBoundingClientRect(), sx = e.clientX, sy = e.clientY;
    const avant = { left: el.style.left, top: el.style.top, width: el.style.width, height: el.style.height, max: w.max, snap: w.snap ?? null, prev: w.prev ?? null };
    let ox = 0, oy = 0, x = 0, y = 0, cx = sx, cy = sy, moved = false, snap: Zone | null = null;
    tb.setPointerCapture(e.pointerId);
    // La fenêtre se déplace par transformation : son contenu n'est ni remis en page ni redessiné.
    const img = parImage(() => {
      x = ox + cx - sx; y = Math.max(0, Math.min(r.height - 38, oy + cy - sy));
      el.style.transform = `translate3d(${x - ox}px,${y - oy}px,0)`;
      const z = zoneAt(cx - r.left, cy - r.top, r.width, r.height);
      if (z !== snap) { snap = z; showSnap(z); }
    });
    const mv = (ev: PointerEvent) => {
      cx = ev.clientX; cy = ev.clientY;
      if (!moved) {
        if (Math.abs(cx - sx) + Math.abs(cy - sy) < 5) return;
        moved = true;
        const b = el.getBoundingClientRect(), fr = (sx - b.left) / b.width;
        el.classList.add('drag');
        // Agrandie ou ancrée : elle reprend tout de suite sa taille d'avant, sous la souris.
        if (w.max || (w.snap && w.prev)) {
          w.max = false; el.classList.remove('max');
          if (w.prev) Object.assign(el.style, { width: w.prev.w, height: w.prev.h });
          w.snap = null; w.prev = null;
          Object.assign(el.style, { left: Math.round(sx - r.left - fr * el.offsetWidth) + 'px', top: Math.max(0, Math.round(b.top - r.top)) + 'px' });
          w.onresize && w.onresize();
        }
        ox = el.offsetLeft; oy = el.offsetTop;
      }
      img.demander();
    };
    /** Pose la fenêtre là où elle est vue, sans animer le passage. */
    const poser = (l: string, t: string) => {
      el.style.transform = ''; el.style.left = l; el.style.top = t;
      void el.offsetWidth; el.classList.remove('drag'); showSnap(null);
    };
    const fin = () => {
      tb.removeEventListener('pointermove', mv); tb.removeEventListener('pointerup', up); tb.removeEventListener('pointercancel', up);
      removeEventListener('keydown', touche, true);
    };
    const up = () => {
      fin(); if (!moved) return;
      img.fin(); poser(x + 'px', y + 'px');
      if (snap) snapUser(w, snap); else { retenir(w); emit('wm:change'); }
    };
    const touche = (k: KeyboardEvent) => {
      if (k.key !== 'Escape' || !moved) return;
      k.preventDefault(); k.stopPropagation(); fin(); img.oublier();
      Object.assign(el.style, { width: avant.width, height: avant.height }); poser(avant.left, avant.top);
      w.max = avant.max; w.snap = avant.snap; w.prev = avant.prev; el.classList.toggle('max', w.max);
      w.onresize && w.onresize(); emit('wm:change');
    };
    tb.addEventListener('pointermove', mv); tb.addEventListener('pointerup', up); tb.addEventListener('pointercancel', up);
    addEventListener('keydown', touche, true);
  });
}

/** Taille minimale d'une fenêtre. */
const MINW = 280, MINH = 200;
/** Fenêtres ancrées qui touchent le côté droit (e) ou gauche (w) de `v` : elles suivent le trait de séparation. */
function voisines(v: Win, cote: 'e' | 'w'): Win[] {
  if (!v.snap) return [];
  const a = v.el, bord = cote === 'e' ? a.offsetLeft + a.offsetWidth : a.offsetLeft;
  return deskWins().filter(o => o !== v && o.snap && !o.max && !isMin(o)
    && Math.abs((cote === 'e' ? o.el.offsetLeft : o.el.offsetLeft + o.el.offsetWidth) - bord) <= 2
    && o.el.offsetTop < a.offsetTop + a.offsetHeight && o.el.offsetTop + o.el.offsetHeight > a.offsetTop);
}

/** Redimensionnement par les quatre bords et les quatre coins. */
function resizeWin(w: Win): void {
  // Les poignées s'arrêtent au bord intérieur : le trait autour de la fenêtre, là où on vise, agit comme la poignée voisine.
  const auBord = (e: PointerEvent): HTMLElement | null => {
    if (e.target !== w.el || w.max) return null;
    const r = w.el.getBoundingClientRect(), v = e.clientY - r.top < 4 ? 'n' : r.bottom - e.clientY < 4 ? 's' : '', c = e.clientX - r.left < 4 ? 'w' : r.right - e.clientX < 4 ? 'e' : '';
    return $$('.rz', w.el).find(x => x.dataset.rz === v + c) ?? null;
  };
  w.el.addEventListener('pointermove', e => { const p = auBord(e), c = p ? getComputedStyle(p).cursor : ''; if (w.el.style.cursor !== c) w.el.style.cursor = c; });
  w.el.addEventListener('pointerdown', e => auBord(e)?.dispatchEvent(new PointerEvent('pointerdown', { pointerId: e.pointerId, button: e.button, clientX: e.clientX, clientY: e.clientY, cancelable: true })));
  $$('.rz', w.el).forEach(hd => hd.addEventListener('pointerdown', e => {
    if (w.max || e.button !== 0) return;
    e.preventDefault(); e.stopPropagation(); hd.setPointerCapture(e.pointerId); focus(w);
    const el = w.el, d = hd.dataset.rz!, sx = e.clientX, sy = e.clientY, H = wins.clientHeight;
    const g = { x: el.offsetLeft, y: el.offsetTop, w: el.offsetWidth, h: el.offsetHeight };
    const vs = d === 'e' || d === 'w' ? voisines(w, d).map(o => ({ o, x: o.el.offsetLeft, w: o.el.offsetWidth })) : [];
    let cx = sx, cy = sy, moved = false;
    const img = parImage(() => {
      let dx = cx - sx, dy = cy - sy;
      if (d.includes('w')) dx = Math.min(dx, g.w - MINW); else dx = Math.max(dx, MINW - g.w);
      for (const v of vs) dx = d === 'e' ? Math.min(dx, v.w - MINW) : Math.max(dx, MINW - v.w);
      if (d.includes('n')) dy = Math.max(-g.y, Math.min(dy, g.h - MINH)); else dy = Math.max(MINH - g.h, Math.min(dy, Math.max(0, H - g.y - g.h)));
      if (d.includes('e')) el.style.width = g.w + dx + 'px';
      if (d.includes('w')) Object.assign(el.style, { left: g.x + dx + 'px', width: g.w - dx + 'px' });
      if (d.includes('s')) el.style.height = g.h + dy + 'px';
      if (d.includes('n')) Object.assign(el.style, { top: g.y + dy + 'px', height: g.h - dy + 'px' });
      for (const v of vs) {
        if (d === 'e') Object.assign(v.o.el.style, { left: v.x + dx + 'px', width: v.w - dx + 'px' }); else v.o.el.style.width = v.w + dx + 'px';
        v.o.onresize && v.o.onresize();
      }
      w.onresize && w.onresize();
    });
    const mv = (ev: PointerEvent) => {
      cx = ev.clientX; cy = ev.clientY;
      if (!moved) { if (cx === sx && cy === sy) return; moved = true; el.classList.add('size'); if (!vs.length) { w.snap = null; w.prev = null; } }
      img.demander();
    };
    const up = () => {
      hd.removeEventListener('pointermove', mv); hd.removeEventListener('pointerup', up); hd.removeEventListener('pointercancel', up);
      img.fin(); el.classList.remove('size');
      if (moved) { retenir(w); emit('wm:change'); }
    };
    hd.addEventListener('pointermove', mv); hd.addEventListener('pointerup', up); hd.addEventListener('pointercancel', up);
  }));
  // Double-clic sur le bord du haut ou du bas : toute la hauteur de l'écran.
  $$('.rz.n,.rz.s', w.el).forEach(hd => hd.addEventListener('dblclick', () => {
    if (w.max || w.snap) return;
    bouger(w, () => Object.assign(w.el.style, { top: '0px', height: wins.clientHeight + 'px' }));
    w.onresize && w.onresize(); retenir(w); emit('wm:change');
  }));
}
