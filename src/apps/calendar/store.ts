import { emit } from '../../core/bus';
import { store } from '../../core/store';
import { toast } from '../../shell/toast';
import { dayKey, dueReminders, type CalEvent } from './events';

export const loadEvents = (): CalEvent[] => {
  const v = store.get<CalEvent[]>('events', []);
  return Array.isArray(v) ? v : [];
};

export function saveEvents(evs: CalEvent[]): void {
  store.set('events', evs);
  emit('events');
}

/** Envoie les rappels arrivés à échéance (vérifiés toutes les 15 secondes). */
export function checkReminders(now = new Date()): void {
  const evs = loadEvents(), due = dueReminders(evs, now);
  if (!due.length) return;
  for (const e of due) {
    e.done = true;
    const day = e.date === dayKey(now) ? 'Aujourd’hui' : 'Demain';
    toast(e.title, e.time ? `${day} à ${e.time.replace(':', ' h ')}` : day);
  }
  saveEvents(evs);
}
