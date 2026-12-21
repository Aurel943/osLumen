import { $, h } from '../core/dom';
import { emit } from '../core/bus';
import { Q } from '../settings/state';
import { play, type Sound } from './sound';
import { logError } from '../core/journal';

export interface Notif { t: string; b: string; time: Date }
/** Historique des notifications, la plus récente en premier. */
export const notifs: Notif[] = [];

/** Affiche une notification (sauf en mode Ne pas déranger) et l'ajoute à l'historique. `act` : action au clic. */
export function toast(t: string, b?: string, sound: Sound | null = 'notif', act?: () => void): void {
  notifs.unshift({ t, b: b || '', time: new Date() });
  if (sound === 'error') logError('Notification', b ? `${t} : ${b}` : t);
  emit('notif');
  if (Q.dnd) return;
  if (sound) play(sound);
  const d = h('div', 'toast'); const bt = h('b'); bt.textContent = t;
  d.append(bt, document.createTextNode(b || '')); $('#toasts').append(d);
  const out = () => { d.classList.add('out'); setTimeout(() => d.remove(), 300); };
  if (act) { d.classList.add('act'); d.onclick = () => { out(); act(); }; }
  setTimeout(out, act ? 8000 : 4200);
}
