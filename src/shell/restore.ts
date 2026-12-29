import { emit, on } from '../core/bus';
import { noter } from '../core/historique';
import { store } from '../core/store';
import { S } from '../settings/state';
import { W, getApps, isMin, minimize, moveToDesk, openApp, restore, snapTo, toggleMax, type Win } from '../wm/wm';
import type { Zone } from '../wm/snap';

/** Fenêtre enregistrée pour la session suivante. */
export interface SavedWin {
  app: string;
  /** Argument d'ouverture s'il se garde tel quel (chemin de fichier, onglet…). */
  arg?: string | string[];
  rect: { x: number; y: number; w: number; h: number };
  max: boolean;
  min: boolean;
  snap: Zone | null;
  prev: { w: string; h: string } | null;
  /** Bureau virtuel (absent : le premier). */
  desk?: number;
}

const KEY = 'session';
let ready = false, timer: ReturnType<typeof setTimeout> | undefined;

const keepArg = (a: unknown): string | string[] | undefined =>
  typeof a === 'string' ? a : Array.isArray(a) && a.every(x => typeof x === 'string') ? a as string[] : undefined;

export const snapWin = (w: Win): SavedWin => ({
      app: w.app, arg: keepArg(w.arg),
      rect: { x: parseFloat(w.el.style.left) || 0, y: parseFloat(w.el.style.top) || 0, w: parseFloat(w.el.style.width) || 0, h: parseFloat(w.el.style.height) || 0 },
      max: w.max, min: isMin(w), snap: w.snap ?? null, prev: w.prev ?? null, desk: w.desk ?? 0
});
/** État des fenêtres ouvertes, de la plus basse à la plus haute. */
export const snapshot = (): SavedWin[] => Object.values(W).sort((a, b) => +a.el.style.zIndex - +b.el.style.zIndex).map(snapWin);

const save = (): void => { clearTimeout(timer); timer = undefined; store.set(KEY, S.restore ? snapshot() : []); };

/** Avant d'éteindre : la disposition est gardée telle quelle, la fermeture des fenêtres qui suit n'y change rien. */
export const figerSession = (): void => { if (ready) save(); ready = false; };
/** L'ordinateur ne s'est finalement pas éteint : la disposition est suivie à nouveau. */
export const reprendreSession = (): void => { ready = true; save(); };

/** Rouvre les fenêtres de la dernière session (au premier déverrouillage), si le réglage est actif. */
export function restoreSession(host: HTMLElement = document.querySelector<HTMLElement>('#wins')!): void {
  const list = S.restore ? store.get<SavedWin[]>(KEY, []) : [];
  for (const s of Array.isArray(list) ? list : []) rouvrir(s, host);
  ready = true;
  emit('session');
  save();
}
/** Rouvre une fenêtre à sa place. */
export function rouvrir(s: SavedWin, host: HTMLElement = document.querySelector<HTMLElement>('#wins')!): Win | undefined {
  const apps = getApps(), dw = host.clientWidth, dh = host.clientHeight;
  if (!apps[s.app] || (apps[s.app].hidden && s.arg === undefined)) return;
  const w = openApp(s.app, s.arg);
  if (!w) return;
  // Gardée dans l'écran actuel, qui peut être plus petit que celui d'avant.
  const ww = Math.max(280, Math.min(s.rect.w, dw)), wh = Math.max(200, Math.min(s.rect.h, dh));
  Object.assign(w.el.style, { left: Math.max(0, Math.min(dw - ww, s.rect.x)) + 'px', top: Math.max(0, Math.min(dh - wh, s.rect.y)) + 'px', width: ww + 'px', height: wh + 'px' });
  if (s.snap) { snapTo(w, s.snap); w.prev = s.prev; }
  if (s.max !== w.max && (s.max || innerWidth >= 700)) toggleMax(w);
  if (s.min) minimize(w);
  if ((s.desk ?? 0) !== w.desk) moveToDesk(w, Math.min(7, s.desk ?? 0));
  w.onresize && w.onresize();
  return w;
}

/** Enregistre la disposition peu après chaque changement, et à la fermeture de la page. */
export function initSessionStore(): void {
  on('wm:change', () => { if (!ready) return; clearTimeout(timer); timer = setTimeout(save, 300); });
  addEventListener('pagehide', () => { if (ready) save(); });
  // Fenêtre fermée par erreur : elle se rouvre à la même place, sur le même bureau.
  on('wm:closing', w => {
    if (!ready || w.app === 'historique' || (getApps()[w.app]?.hidden && w.arg === undefined)) return;
    const s = snapWin(w), titre = w.el.querySelector('.tt')?.textContent || getApps()[w.app].n;
    noter('fenetre', `Fenêtre « ${titre} » fermée`, () => { const n = rouvrir(s); if (!n) throw new Error('cette fenêtre ne peut pas être rouverte'); restore(n); });
  });
}
