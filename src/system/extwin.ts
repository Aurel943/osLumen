/**
 * Session Lumen OS sur Linux : fenêtres des autres applis (Firefox, .exe, Boutique) dans la barre des tâches,
 * la vue des tâches et les bureaux virtuels, ancrées aux bords comme celles de Lumen, et leurs notifications
 * affichées comme les siennes. Rien dans un navigateur ni hors de la session.
 */
import { emit, on } from '../core/bus';
import { inTauri } from '../core/env';
import { annonce } from '../shell/toast';
import { margesApplis } from '../settings/barre';
import { isSession } from './controls';
import { appliDeClasse, appliInstallee, launchInstalled } from './launcher';
import { lock } from '../shell/session';
import { blurActive, curDesk, deskCount, ensureDesks, focus, getActive, setNext, showSnap, switchDesk, topWin, type Win } from '../wm/wm';
import { contenir, nextZone, zoneAt, zoneRect, type Rect, type Zone } from '../wm/snap';

export interface ExtWin extends Rect { id: number; title: string; class: string; active: boolean; hidden: boolean; icon: string | null; /** Bureau virtuel ; -1 : tous. */ desk: number; max: boolean; /** Plein écran (vidéo, jeu). */ full: boolean; /** Fenêtre du Navigateur de Lumen (« web1 »), absente de EXT. */ label: string | null }

/** Fenêtres des autres applis, dans l'ordre d'ouverture. */
export let EXT: ExtWin[] = [];
/** Toutes les fenêtres natives, celles du Navigateur de Lumen comprises. */
export let TOPS: ExtWin[] = [];
/** Celles d'un bureau virtuel. */
export const onDeskExt = (w: ExtWin, d = curDesk()): boolean => w.desk < 0 || w.desk === d;
export const deskExt = (d = curDesk()): ExtWin[] => EXT.filter(w => onDeskExt(w, d));
/** Dernière fenêtre externe active : le clic sur la barre des tâches donne d'abord le clavier à Lumen OS. */
let last = 0;
export const lastExt = (): number => last;

// Ordre d'empilement commun aux fenêtres de Lumen (« w3 ») et à celles des autres applis : plus grand, plus haut.
const ORD = new Map<string | number, number>();
let haut = 0;
const monter = (id: string | number): void => { ORD.set(id, ++haut); };
export const ordre = (id: string | number): number => ORD.get(id) ?? 0;
/** Fenêtre native la plus haute du bureau affiché. */
const topExt = (): ExtWin | undefined => TOPS.filter(w => !w.hidden && onDeskExt(w)).sort((a, b) => ordre(b.id) - ordre(a.id))[0];

/** Fenêtre à activer quand la vue des tâches se ferme. */
let attente: ExtWin | null = null;
let here = false;
/** Lumen OS est le bureau de la machine : il peut ranger les fenêtres des autres applis. */
export const extHere = (): boolean => here;

async function invoke<T>(cmd: string, args?: Record<string, unknown>): Promise<T> {
  const { invoke } = await import('@tauri-apps/api/core');
  return invoke<T>(cmd, args);
}

export type ExtAction = 'activate' | 'minimize' | 'close' | 'maximize' | 'unmaximize';
export function extAction(w: { id: number }, action: ExtAction): void {
  if (action === 'activate') { last = w.id; attente = null; }
  invoke('ext_window_action', { id: w.id, action }).catch(() => { /* fenêtre déjà fermée */ }).finally(poll);
}
/** Envoie une fenêtre sur un autre bureau virtuel (créé s'il n'existe pas). */
export function extToDesk(w: { id: number }, d: number): void {
  ensureDesks(d + 1);
  invoke('ext_desk', { id: w.id, desk: d }).catch(() => { /* fermée */ }).finally(poll);
}

/**
 * Une appli s'ouvre parfois plus grande que l'écran (OBS, 960 points de haut), ou avec le bas sous la barre des tâches :
 * ses boutons du bas seraient hors d'atteinte. Regardée deux fois, car beaucoup reprennent leur taille juste après.
 */
let premiere = true;
function nouvelle(id: number): void {
  for (const ms of [250, 1500]) setTimeout(() => void invoke<ExtWin[]>('ext_windows').then(l => {
    const w = l.find(x => x.id === id); if (!w || w.max || w.full || w.hidden || PLACE.has(id) || !w.w) return;
    const r = contenir(w, utile(ecranDe(w))); if (r) void placer(id, r);
  }).catch(() => { /* fermée */ }), ms);
}

let sig = '';
async function poll(): Promise<void> {
  const v = await invoke<ExtWin[]>('ext_windows').catch(() => TOPS);
  const a = v.find(w => w.active && !w.label); if (a) last = a.id;
  const s = JSON.stringify(v.map(w => [w.id, w.title, w.hidden, w.active, !!w.icon, w.desk, w.max, w.full, w.x, w.y, w.w, w.h]));
  if (s === sig) return;
  sig = s; TOPS = v; EXT = v.filter(w => !w.label);
  for (const w of v) if (!ORD.has(w.id)) { monter(w.id); if (!premiere) nouvelle(w.id); }
  premiere = false;
  for (const id of PLACE.keys()) if (!v.some(w => w.id === id)) PLACE.delete(id);
  // Fenêtre activée par une appli sur un autre bureau : on la suit.
  if (a && a.desk >= 0 && a.desk !== curDesk() && a.desk < deskCount()) switchDesk(a.desk);
  emit('ext:change');
}

// ---------------------------------------------------------------- ancrage

/** Zone d'une fenêtre ancrée, et son cadre d'avant. */
const PLACE = new Map<number, { zone: Zone; avant: Rect | null }>();
let ecrans: Rect[] = [];

/** Partie utile d'un écran, en pixels : le principal garde sa barre des tâches. */
function utile(e: Rect): Rect {
  const p = ecrans[0], principal = !p || (p.x === e.x && p.y === e.y);
  if (!principal) return e;
  const m = margesApplis(), k = e.w / innerWidth, px = (n: number) => Math.round(n * k);
  return { x: e.x + px(m.gauche), y: e.y + px(m.haut), w: e.w - px(m.gauche + m.droite), h: e.h - px(m.haut + m.bas) };
}
const ecranDe = (w: Rect): Rect => ecrans.find(e => w.x + w.w / 2 >= e.x && w.x + w.w / 2 < e.x + e.w && w.y + 10 >= e.y && w.y + 10 < e.y + e.h) ?? ecrans[0] ?? { x: 0, y: 0, w: innerWidth, h: innerHeight };
const placer = (id: number, r: Rect) => invoke('ext_place', { id, x: Math.round(r.x), y: Math.round(r.y), w: Math.round(r.w), h: Math.round(r.h) }).catch(() => { /* fermée */ }).finally(poll);

export function extSnap(w: ExtWin, z: Zone, e: Rect = ecranDe(w)): void {
  if (z === 'm') { PLACE.delete(w.id); extAction(w, 'maximize'); return; }
  const u = utile(e), r = zoneRect(z, u.w, u.h);
  PLACE.set(w.id, { zone: z, avant: PLACE.get(w.id)?.avant ?? (w.max ? null : { x: w.x, y: w.y, w: w.w, h: w.h }) });
  void placer(w.id, { ...r, x: u.x + r.x, y: u.y + r.y });
}
/** Rend à une fenêtre ancrée sa taille d'avant. */
function extUnsnap(w: ExtWin): void {
  const p = PLACE.get(w.id), u = utile(ecranDe(w));
  PLACE.delete(w.id);
  void placer(w.id, p?.avant ?? { x: u.x + u.w * .15, y: u.y + u.h * .1, w: u.w * .7, h: u.h * .75 });
}
/** Ctrl + Alt + flèche sur une fenêtre d'une autre appli. */
export function extSnapKey(id: number, dir: 'left' | 'right' | 'up' | 'down'): void {
  const w = TOPS.find(x => x.id === id); if (!w) return;
  const z = nextZone(PLACE.get(id)?.zone ?? null, w.max, dir);
  if (z === 'min') extAction(w, 'minimize');
  else if (z === 'restore') { if (w.max) extAction(w, 'unmaximize'); else extUnsnap(w); }
  else extSnap(w, z);
}

interface Glisse { id: number; x: number; y: number; ecran: Rect; fin: boolean }
/** Fenêtre d'une autre appli glissée à la souris : zones d'ancrage sur les bords, comme pour celles de Lumen. */
function glisse(g: Glisse): void {
  const u = utile(g.ecran), principal = !ecrans[0] || (ecrans[0].x === g.ecran.x && ecrans[0].y === g.ecran.y);
  const z = zoneAt(g.x - u.x, g.y - u.y, u.w, u.h);
  showSnap(!g.fin && principal ? z : null);
  if (!g.fin) return;
  const w = TOPS.find(x => x.id === g.id), p = PLACE.get(g.id);
  if (z && w) { extSnap(w, z, g.ecran); return; }
  if (!p) return;
  // Décrochée : elle reprend sa taille d'avant, sous la souris.
  PLACE.delete(g.id);
  if (p.avant) void placer(g.id, { x: g.x - p.avant.w / 2, y: Math.max(u.y, g.y - 12), w: p.avant.w, h: p.avant.h });
}

/** Pixels de l'écran pour un pixel de la page. */
export const echelle = (): number => (ecrans[0]?.w ?? innerWidth) / innerWidth;

/** Écran principal, celui de la fenêtre de Lumen, en pixels. */
export const ecranPrincipal = (): Rect => ecrans[0] ?? { x: 0, y: 0, w: innerWidth, h: innerHeight };

const relireEcrans = async () => { ecrans = (await invoke<{ ecrans: Rect[] }>('bureaux_get')).ecrans; };

/** Clic sur la notification d'une appli : elle est prévenue (la bonne conversation s'ouvre), et sa fenêtre passe devant. */
async function suivreNotif(id: number, cle: string | null, clic: boolean): Promise<void> {
  if (clic) { await invoke('notif_clic', { id }).catch(() => { /* appli fermée */ }); await new Promise(r => setTimeout(r, 400)); await poll(); }
  if (!cle) return;
  const w = EXT.filter(x => appliDeClasse(x.class)?.cle === cle).sort((a, b) => ordre(b.id) - ordre(a.id))[0];
  if (w) extAction(w, 'activate');
  else if (!clic) await launchInstalled(cle).catch(() => { /* désinstallée depuis */ });
}

export async function initExtWindows(): Promise<void> {
  if (!inTauri() || !(await isSession())) return;
  here = true;
  // Bureau relancé après un arrêt : les bureaux virtuels d'avant sont toujours là, avec leurs fenêtres.
  const b = await invoke<{ cur: number; n: number; ecrans: Rect[] }>('bureaux_get').catch(() => ({ cur: 0, n: 1, ecrans: [] }));
  ecrans = b.ecrans;
  // Un seul bureau : la session commence, ce sont les espaces enregistrés qui décident.
  if (b.n > 1) { ensureDesks(b.n); switchDesk(b.cur); }
  const bureaux = () => void invoke('bureaux_set', { cur: curDesk(), n: deskCount() }).catch(() => {});
  on('desk', bureaux); if (deskCount() > 1) bureaux();
  // Bureau supprimé : les fenêtres des bureaux suivants reculent d'un rang, comme celles de Lumen.
  on('desk:removed', (n: number) => { for (const w of TOPS) if (w.desk === n && n > 0 || w.desk > n) void invoke('ext_desk', { id: w.id, desk: w.desk === n ? n - 1 : w.desk - 1 }).catch(() => {}); });
  on('desk:added', (n: number) => { for (const w of TOPS) if (w.desk >= n) void invoke('ext_desk', { id: w.id, desk: w.desk + 1 }).catch(() => {}); });
  // Fenêtre de Lumen activée : elle passe devant tout. Pas quand elle l'est seulement parce qu'on a changé de bureau.
  let vu: Win | null = null, bureau = curDesk();
  on('desk', () => { bureau = curDesk(); });
  on('wm:change', () => {
    const a = getActive(); if (a === vu) return;
    vu = a; if (!a) return;
    last = 0; if (bureau === curDesk() || !ORD.has(a.id)) monter(a.id);
    // Choisie au clavier ou par une notification : le clavier quitte l'autre appli.
    if (!document.hasFocus()) void import('@tauri-apps/api/window').then(m => m.getCurrentWindow().setFocus()).catch(() => {});
  });
  setNext(t => {
    const w = topExt(); if (!w || (t && ordre(t.id) > ordre(w.id))) return false;
    // Vue des tâches ouverte : une autre appli passerait par-dessus. Elle attend la fermeture.
    if (document.querySelector('#tview')) attente = w; else extAction(w, 'activate');
    return true;
  });
  on('taches:fin', () => setTimeout(() => { const w = attente; attente = null; if (w && !getActive()) extAction(w, 'activate'); }));
  const { listen } = await import('@tauri-apps/api/event');
  await listen('lumen:fenetres', poll);
  await listen<number>('lumen:actif', e => {
    const id = e.payload;
    // Plus aucune autre appli active : la fenêtre la plus haute de Lumen prend la suite.
    if (!id) { const t = topWin(), w = topExt(); if (!getActive() && t && !(w && ordre(w.id) > ordre(t.id))) focus(t); void poll(); return; }
    if (!TOPS.find(w => w.id === id)?.label) last = id; else last = 0;
    monter(id); blurActive(); emit('ext:active', id); void poll();
  });
  await listen<Glisse>('lumen:glisse', e => glisse(e.payload));
  // Écran ou barre des tâches changés : les fenêtres ancrées reprennent leur place dans ce qui reste.
  const replacer = () => { for (const [id, p] of PLACE) { const w = TOPS.find(x => x.id === id); if (w) extSnap(w, p.zone); } };
  await listen('lumen:ecrans', async () => { await relireEcrans(); replacer(); });
  on('barre', replacer);
  void poll(); setInterval(poll, 5000);
  await listen<{ id: number; app: string; summary: string; body: string; cle: string | null; clic: boolean }>('lumen:notif', e => {
    const n = e.payload, connue = !!n.cle && !!appliInstallee(n.cle);
    annonce(n.app, n.summary || n.app, n.body, n.clic || connue ? () => void suivreNotif(n.id, connue ? n.cle : null, n.clic) : undefined);
  });
  // Mise en veille (capot fermé…) : écran verrouillé au réveil.
  await listen('lumen:sleep', () => lock());
}
