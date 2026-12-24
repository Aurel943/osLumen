import { emit, on } from '../core/bus';
import { store } from '../core/store';
import { S } from '../settings/state';
import { W, getApps, isMin, minimize, moveToDesk, openApp, snapTo, toggleMax, type Win } from '../wm/wm';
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

/** État des fenêtres ouvertes, de la plus basse à la plus haute. */
export function snapshot(): SavedWin[] {
  return Object.values(W)
    .sort((a, b) => +a.el.style.zIndex - +b.el.style.zIndex)
    .map((w: Win) => ({
      app: w.app, arg: keepArg(w.arg),
      rect: { x: parseFloat(w.el.style.left) || 0, y: parseFloat(w.el.style.top) || 0, w: parseFloat(w.el.style.width) || 0, h: parseFloat(w.el.style.height) || 0 },
      max: w.max, min: isMin(w), snap: w.snap ?? null, prev: w.prev ?? null, desk: w.desk ?? 0
    }));
}

const save = (): void => { clearTimeout(timer); timer = undefined; store.set(KEY, S.restore ? snapshot() : []); };

/** Rouvre les fenêtres de la dernière session (au premier déverrouillage), si le réglage est actif. */
export function restoreSession(host: HTMLElement = document.querySelector<HTMLElement>('#wins')!): void {
  const list = S.restore ? store.get<SavedWin[]>(KEY, []) : [];
  const apps = getApps(), dw = host.clientWidth, dh = host.clientHeight;
  for (const s of Array.isArray(list) ? list : []) {
    if (!apps[s.app] || (apps[s.app].hidden && s.arg === undefined)) continue;
    const w = openApp(s.app, s.arg);
    if (!w) continue;
    // Gardée dans l'écran actuel, qui peut être plus petit que celui d'avant.
    const ww = Math.max(280, Math.min(s.rect.w, dw)), wh = Math.max(200, Math.min(s.rect.h, dh));
    Object.assign(w.el.style, { left: Math.max(0, Math.min(dw - ww, s.rect.x)) + 'px', top: Math.max(0, Math.min(dh - wh, s.rect.y)) + 'px', width: ww + 'px', height: wh + 'px' });
    if (s.snap) { snapTo(w, s.snap); w.prev = s.prev; }
    if (s.max !== w.max && (s.max || innerWidth >= 700)) toggleMax(w);
    if (s.min) minimize(w);
    if (s.desk) moveToDesk(w, Math.min(8, s.desk));
    w.onresize && w.onresize();
  }
  ready = true;
  emit('session');
  save();
}

/** Enregistre la disposition peu après chaque changement, et à la fermeture de la page. */
export function initSessionStore(): void {
  on('wm:change', () => { if (!ready) return; clearTimeout(timer); timer = setTimeout(save, 300); });
  addEventListener('pagehide', () => { if (ready) save(); });
}
