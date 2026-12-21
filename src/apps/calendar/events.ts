/** Événements du calendrier (logique pure, testée). */
export interface CalEvent {
  id: string;
  /** Jour au format AAAA-MM-JJ. */
  date: string;
  /** Heure HH:MM, vide pour la journée entière. */
  time: string;
  title: string;
  /** Rappel en minutes avant l'heure (null : pas de rappel). */
  remind: number | null;
  /** Rappel déjà envoyé. */
  done?: boolean;
}

const pad = (n: number): string => String(n).padStart(2, '0');

export const dayKey = (d: Date): string => `${d.getFullYear()}-${pad(d.getMonth() + 1)}-${pad(d.getDate())}`;

export function parseDay(k: string): Date {
  const [y, m, d] = k.split('-').map(Number);
  return new Date(y, m - 1, d);
}

/** Les 42 cases d'un mois, semaines commençant le lundi. */
export function monthGrid(y: number, m: number): { date: Date; key: string; out: boolean }[] {
  const first = (new Date(y, m, 1).getDay() + 6) % 7;
  return Array.from({ length: 42 }, (_, i) => {
    const date = new Date(y, m, i - first + 1);
    return { date, key: dayKey(date), out: date.getMonth() !== m };
  });
}

/** Événements d'un jour, triés par heure (journée entière d'abord). */
export const eventsOn = (evs: CalEvent[], key: string): CalEvent[] =>
  evs.filter((e) => e.date === key).sort((a, b) => a.time.localeCompare(b.time) || a.title.localeCompare(b.title, 'fr'));

/** Moment du rappel d'un événement (null si aucun). Journée entière : 9 h. */
export function remindAt(e: CalEvent): Date | null {
  if (e.remind == null) return null;
  const d = parseDay(e.date);
  const [h, mi] = (e.time || '09:00').split(':').map(Number);
  d.setHours(h, mi - e.remind, 0, 0);
  return d;
}

/** Rappels à envoyer maintenant (pas plus d'un jour de retard). */
export const dueReminders = (evs: CalEvent[], now: Date): CalEvent[] =>
  evs.filter((e) => {
    if (e.done) return false;
    const t = remindAt(e);
    return !!t && t.getTime() <= now.getTime() && now.getTime() - t.getTime() < 86_400_000;
  });

export const newId = (): string => Date.now().toString(36) + Math.random().toString(36).slice(2, 7);

export const REMINDERS: [number | null, string][] = [
  [null, 'Aucun rappel'], [0, 'À l’heure'], [5, '5 min avant'], [15, '15 min avant'], [60, '1 h avant'], [1440, 'La veille'],
];
