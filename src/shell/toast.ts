import { $, h } from '../core/dom';
import { emit } from '../core/bus';
import { Q, S, saveS } from '../settings/state';
import { courant } from '../settings/espaces';
import { store } from '../core/store';
import { play, type Sound } from './sound';
import { logError } from '../core/journal';

export interface Notif { t: string; b: string; time: Date; /** Action au clic, aussi dans la liste des notifications. */ act?: () => void; /** Appli qui l'envoie, si on peut la faire taire. */ app?: string }
/** Historique des notifications, la plus récente en premier. */
export const notifs: Notif[] = [];
/** Notifications gardées, et montrées en même temps. */
const GARDER = 50, VISIBLES = 4;
/** Notifications arrivées depuis la dernière ouverture du panneau. */
let neuves = 0;
export const unread = (): number => neuves;
export function markRead(): void { if (neuves) { neuves = 0; emit('notif'); } }

/** Affiche une notification (sauf en mode Ne pas déranger) et l'ajoute à l'historique. `act` : action au clic. */
export const toast = (t: string, b?: string, sound: Sound | null = 'notif', act?: () => void): void => show(t, b, sound, act, false);
/** Notification affichée même en mode Ne pas déranger (batterie, réveil, veille), et plus longtemps. */
export const urgent = (t: string, b?: string, sound: Sound | null = 'notif', act?: () => void): void => show(t, b, sound, act, true);

/** Parties de Lumen OS qui envoient des notifications d'elles-mêmes. */
const LUMEN = ['Calendrier', 'Mises à jour', 'Clés USB et disques', 'Sauvegarde'];
const vues = (): string[] => store.get<string[]>('notifapps', []);
/** Tout ce qu'on peut faire taire : Lumen OS, puis les applis qui ont déjà envoyé une notification. */
export const emetteurs = (): string[] => [...LUMEN, ...vues().filter(a => !LUMEN.includes(a)).sort((a, b) => a.localeCompare(b, 'fr'))];
export const muette = (app: string): boolean => S.muets.includes(app);
export function taire(app: string, oui: boolean): void { S.muets = oui ? [...new Set([...S.muets, app])] : S.muets.filter(a => a !== app); saveS(); }
/** Notification envoyée par une appli : rien ne s'affiche si la personne l'a fait taire. */
export function annonce(app: string, t: string, b?: string, act?: () => void): void {
  if (app && !LUMEN.includes(app) && !vues().includes(app)) store.set('notifapps', [app, ...vues()].slice(0, 40));
  if (app && (muette(app) || courant()?.muets.includes(app))) return;
  show(t, b, 'notif', act, false, app);
}

/** Retire une notification de l'écran, avec sa petite sortie. */
function sortir(d: HTMLElement): void {
  if (d.classList.contains('out')) return;
  d.classList.add('out'); setTimeout(() => d.remove(), 260);
}

function show(t: string, b: string | undefined, sound: Sound | null, act: (() => void) | undefined, force: boolean, app?: string): void {
  // Le même message coup sur coup : une seule ligne, remise à l'heure.
  if (notifs[0]?.t === t && notifs[0].b === (b || '')) notifs.shift(); else if (sound) neuves++;
  notifs.unshift({ t, b: b || '', time: new Date(), act, app });
  if (notifs.length > GARDER) notifs.length = GARDER;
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
  if (act) { d.classList.add('act'); d.onclick = () => { sortir(d); act(); }; }
  // Un long message reste plus longtemps.
  lancer(force ? 20_000 : act ? 8000 : Math.max(4200, Math.min(9000, 1500 + (t.length + (b?.length ?? 0)) * 55)));
}
