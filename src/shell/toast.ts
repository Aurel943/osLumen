import { $, h } from '../core/dom';
import { emit } from '../core/bus';
import { Q } from '../settings/state';
import { play, type Sound } from './sound';

export interface Notif { t: string; b: string; time: Date }
/** Historique des notifications, la plus récente en premier. */
export const notifs: Notif[] = [];

/** Affiche une notification (sauf en mode Ne pas déranger) et l'ajoute à l'historique. */
export function toast(t: string, b?: string, sound: Sound | null = 'notif'): void {
  notifs.unshift({ t, b: b || '', time: new Date() });
  emit('notif');
  if (Q.dnd) return;
  if (sound) play(sound);
  const d = h('div', 'toast'); const bt = h('b'); bt.textContent = t;
  d.append(bt, document.createTextNode(b || '')); $('#toasts').append(d);
  setTimeout(() => { d.classList.add('out'); setTimeout(() => d.remove(), 300); }, 4200);
}
