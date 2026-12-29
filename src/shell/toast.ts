import { $, h } from '../core/dom';
import { emit } from '../core/bus';
import { Q, S, saveS } from '../settings/state';
import { courant } from '../settings/espaces';
import { store } from '../core/store';
import { play, type Sound } from './sound';
import { logError } from '../core/journal';
import { getApps, openApp } from '../wm/wm';

/** Ce qui s'ouvre au clic, et marche encore après un redémarrage : une appli et son argument, ou ['ouvrir', chemin d'un fichier]. */
export type Cible = [appli: string, arg?: unknown];
export type Clic = (() => void) | Cible;
export interface Notif { t: string; b: string; time: Date; /** Action au clic, aussi dans la liste des notifications. */ act?: Clic; /** Appli qui l'envoie, si on peut la faire taire. */ app?: string }
/** Historique des notifications, la plus récente en premier. */
export const notifs: Notif[] = [];
/** Notifications gardées, et montrées en même temps. */
const GARDER = 50, VISIBLES = 4;
/** Notifications arrivées depuis la dernière ouverture du panneau. */
let neuves = 0;
export const unread = (): number => neuves;
export function markRead(): void { if (neuves) { neuves = 0; garder(); emit('notif'); } }
export function agir(a: Clic): void {
  if (typeof a === 'function') a();
  else if (a[0] === 'ouvrir') void import('../apps/openFile').then(m => m.openFile(a[1] as string[]));
  else if (getApps()[a[0]]) openApp(a[0], a[1]);
}

/** Invitation à cliquer, retirée d'une notification dont l'action n'existe plus après un redémarrage. */
const INVITE = /[\s:·,]*(?:puis )?cliquez .*$/i;
interface Gardee { t: string; b: string; q: number; act?: Cible; app?: string }
function garder(): void {
  store.set('notifs', { neuves, l: notifs.map((n): Gardee => ({ t: n.t, b: typeof n.act === 'function' ? n.b.replace(INVITE, '') : n.b, q: n.time.getTime(), act: Array.isArray(n.act) ? n.act : undefined, app: n.app })) });
}
/** Au démarrage : les notifications de la dernière session reviennent dans la liste, sans se réafficher. */
export function chargerNotifs(): void {
  const g = store.get<{ neuves?: number; l?: Gardee[] } | null>('notifs', null);
  const l = (Array.isArray(g?.l) ? g.l : []).filter(n => n && typeof n.t === 'string' && typeof n.b === 'string' && Number.isFinite(n.q));
  notifs.splice(0, notifs.length, ...l.slice(0, GARDER).map(n => ({ t: n.t, b: n.b, time: new Date(n.q), act: Array.isArray(n.act) && typeof n.act[0] === 'string' ? n.act : undefined, app: typeof n.app === 'string' ? n.app : undefined })));
  neuves = Math.min(Number(g?.neuves) || 0, notifs.length);
}
/** Retire une notification de la liste. */
export function effacer(n: Notif): void { const i = notifs.indexOf(n); if (i >= 0) { notifs.splice(i, 1); garder(); } }
export function oublierNotifs(): void { notifs.length = 0; neuves = 0; garder(); emit('notif'); }

/** Affiche une notification (sauf en mode Ne pas déranger) et l'ajoute à l'historique. `act` : action au clic. */
export const toast = (t: string, b?: string, sound: Sound | null = 'notif', act?: Clic): void => show(t, b, sound, act, false);
/** Notification affichée même en mode Ne pas déranger (batterie, réveil, veille), et plus longtemps. */
export const urgent = (t: string, b?: string, sound: Sound | null = 'notif', act?: Clic): void => show(t, b, sound, act, true);

/** Parties de Lumen OS qui envoient des notifications d'elles-mêmes. */
const LUMEN = ['Calendrier', 'Mises à jour', 'Clés USB et disques', 'Sauvegarde'];
const vues = (): string[] => store.get<string[]>('notifapps', []);
/** Tout ce qu'on peut faire taire : Lumen OS, puis les applis qui ont déjà envoyé une notification. */
export const emetteurs = (): string[] => [...LUMEN, ...vues().filter(a => !LUMEN.includes(a)).sort((a, b) => a.localeCompare(b, 'fr'))];
export const muette = (app: string): boolean => S.muets.includes(app);
export function taire(app: string, oui: boolean): void { S.muets = oui ? [...new Set([...S.muets, app])] : S.muets.filter(a => a !== app); saveS(); }
/** Notification envoyée par une appli : rien ne s'affiche si la personne l'a fait taire. */
export function annonce(app: string, t: string, b?: string, act?: Clic): void {
  if (app && !LUMEN.includes(app) && !vues().includes(app)) store.set('notifapps', [app, ...vues()].slice(0, 40));
  if (app && (muette(app) || courant()?.muets.includes(app))) return;
  show(t, b, 'notif', act, false, app);
}

/** Retire une notification de l'écran, avec sa petite sortie. */
function sortir(d: HTMLElement): void {
  if (d.classList.contains('out')) return;
  d.classList.add('out'); setTimeout(() => d.remove(), 260);
}

function show(t: string, b: string | undefined, sound: Sound | null, act: Clic | undefined, force: boolean, app?: string): void {
  // Le même message coup sur coup : une seule ligne, remise à l'heure.
  if (notifs[0]?.t === t && notifs[0].b === (b || '')) { notifs.shift(); if (sound && !neuves) neuves = 1; } else if (sound) neuves++;
  notifs.unshift({ t, b: b || '', time: new Date(), act, app });
  if (notifs.length > GARDER) notifs.length = GARDER;
  garder();
  if (sound === 'error') logError('Notification', b ? `${t} : ${b}` : t);
  emit('notif');
  if (Q.dnd && !force) return;
  if (sound) play(sound);
  const box = $('#toasts'), cle = `${t}\n${b || ''}`;
  for (const o of [...box.children] as HTMLElement[]) if (o.dataset.cle === cle) o.remove();
  const d = h('div', 'toast'); d.dataset.cle = cle;
  const bt = h('b'); bt.textContent = t;
  const x = h('button', 'tx', '✕'); x.setAttribute('aria-label', 'Fermer la notification');
  d.append(x, bt, document.createTextNode(b || '')); box.append(d);
  const l = ([...box.children] as HTMLElement[]).filter(o => !o.classList.contains('out') && !o.classList.contains('copie'));
  l.slice(0, Math.max(0, l.length - VISIBLES)).forEach(sortir);
  // Le temps s'arrête tant que la souris est dessus : on finit de lire.
  let minuterie = 0;
  const lancer = (ms: number) => { clearTimeout(minuterie); minuterie = window.setTimeout(() => sortir(d), ms); };
  d.onpointerenter = () => clearTimeout(minuterie);
  d.onpointerleave = () => lancer(1500);
  x.onclick = e => { e.stopPropagation(); clearTimeout(minuterie); sortir(d); };
  if (act) { d.classList.add('act'); d.onclick = () => { sortir(d); agir(act); }; }
  // Un long message reste plus longtemps.
  lancer(force ? 20_000 : act ? 8000 : Math.max(4200, Math.min(9000, 1500 + (t.length + (b?.length ?? 0)) * 55)));
}
