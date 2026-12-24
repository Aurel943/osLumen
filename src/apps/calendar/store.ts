import { emit } from '../../core/bus';
import { noter, remettre } from '../../core/historique';
import { store } from '../../core/store';
import { annonce } from '../../shell/toast';
import { dayKey, dueReminders, markSent, parseDay, addDays, type CalEvent } from './events';

export const loadEvents = (): CalEvent[] => {
  const v = store.get<CalEvent[]>('events', []);
  return Array.isArray(v) ? v : [];
};

/** Geste de la personne sur l'agenda : retenu dans l'historique. */
export function changeEvents(evs: CalEvent[], texte: string): void {
  const avant = loadEvents(); saveEvents(evs);
  noter('agenda', texte, () => saveEvents(remettre(loadEvents(), avant, evs)));
}
export function saveEvents(evs: CalEvent[]): void {
  store.set('events', evs);
  emit('events');
}

/** Envoie les rappels arrivés à échéance (vérifiés toutes les 15 secondes). */
export function checkReminders(now = new Date()): void {
  const evs = loadEvents(), due = dueReminders(evs, now);
  if (!due.length) return;
  for (const { e, day: k } of due) {
    markSent(e, k);
    const today = dayKey(now);
    const day = k === today ? 'Aujourd’hui' : k === addDays(today, 1) ? 'Demain' : k === addDays(today, -1) ? 'Hier' : parseDay(k).toLocaleDateString('fr-FR', { weekday: 'long', day: 'numeric', month: 'long' }).replace(/^./, c => c.toUpperCase());
    annonce('Calendrier', e.title, e.time ? `${day} à ${e.time.replace(':', ' h ')}` : day);
  }
  saveEvents(evs);
}
