/** Alarmes de l'Horloge (clé « alarmes »), vérifiées chaque seconde par l'horloge du système. */
import { noter, remettre } from '../../core/historique';
import { store } from '../../core/store';
import { dayKey, parseDay } from '../calendar/events';

export interface Alarm { id: string; /** HH:MM */ time: string; /** Jours, 0 = lundi ; vide : une seule fois. */ days: number[]; label: string; on: boolean; /** Une seule fois, ce jour-là (AAAA-MM-JJ) ; sans elle, au prochain passage de l'heure. */ date?: string; /** Dernier jour où elle a sonné, ou passé à sa création. */ last?: string }

export const DAYS = ['lun.', 'mar.', 'mer.', 'jeu.', 'ven.', 'sam.', 'dim.'];
/** Une alarme manquée de peu (ordinateur en veille, page en arrière-plan) sonne encore pendant ce délai. */
const LATE = 10 * 60_000;

export const loadAlarms = (): Alarm[] => { const v = store.get<Alarm[]>('alarmes', []); return Array.isArray(v) ? v : []; };
export const saveAlarms = (l: Alarm[]): void => { store.set('alarmes', l); };
/** Geste de la personne, retenu dans l'historique. */
export function changeAlarms(l: Alarm[], texte: string): void {
  const avant = loadAlarms(); saveAlarms(l);
  noter('agenda', texte, () => saveAlarms(remettre(loadAlarms(), avant, l)));
}

const at = (a: Alarm, now: Date): number => { const [h, m] = a.time.split(':').map(Number), d = new Date(now); d.setHours(h, m, 0, 0); return d.getTime(); };

export function alarmDue(a: Alarm, now: Date): boolean {
  if (!a.on || (a.date && a.date !== dayKey(now)) || a.last === dayKey(now) || (a.days.length && !a.days.includes((now.getDay() + 6) % 7))) return false;
  const late = now.getTime() - at(a, now);
  return late >= 0 && late < LATE;
}
/** À la création ou à la remise en marche : une heure déjà passée aujourd'hui attend le prochain jour. */
export const arm = (a: Alarm, now = new Date()): Alarm => {
  const passee = at(a, now) <= now.getTime(), date = a.date && (a.date > dayKey(now) || (a.date === dayKey(now) && !passee)) ? a.date : undefined;
  return { ...a, on: true, date, last: passee ? dayKey(now) : undefined };
};

export function daysText(d: number[]): string {
  const k = [...d].sort().join('');
  return !k ? 'Une seule fois' : k === '0123456' ? 'Tous les jours' : k === '01234' ? 'Du lundi au vendredi' : k === '56' ? 'Le week-end' : [...d].sort().map(i => DAYS[i]).join(' ');
}

/** Quand elle sonne : ses jours, ou sa date. */
export const quandText = (a: Alarm): string => (a.date && !a.days.length ? parseDay(a.date).toLocaleDateString('fr-FR', { weekday: 'long', day: 'numeric', month: 'long' }).replace(/^./, c => c.toUpperCase()) : daysText(a.days));

/** Alarmes à faire sonner maintenant ; celles d'une seule fois s'éteignent. */
export function takeDue(now = new Date()): Alarm[] {
  const all = loadAlarms(), due = all.filter(a => alarmDue(a, now));
  if (due.length) saveAlarms(all.map(a => (due.includes(a) ? { ...a, last: dayKey(now), on: a.days.length > 0 } : a)));
  return due;
}
