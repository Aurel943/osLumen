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
  /** Rappel déjà envoyé (événement d'une seule fois). */
  done?: boolean;
  /** Dernier jour, pour un événement de plusieurs jours. */
  to?: string;
  /** Répétition : unité, toutes les `every` unités, certains jours de la semaine (0 = lundi), jusqu'au jour `until` compris. */
  repeat?: 'day' | 'week' | 'month' | 'year';
  every?: number;
  days?: number[];
  until?: string;
  /** Dates retirées de la série. */
  skip?: string[];
  /** Série : date de la dernière occurrence dont le rappel est parti. */
  doneOn?: string;
  /** Identifiant d'origine, pour reconnaître un événement importé deux fois. */
  uid?: string;
}

const pad = (n: number): string => String(n).padStart(2, '0');

export const dayKey = (d: Date): string => `${d.getFullYear()}-${pad(d.getMonth() + 1)}-${pad(d.getDate())}`;

/** Même jour, un mois plus tôt ou plus tard ; le 31 janvier donne le 28 (ou 29) février, pas le 3 mars. */
export function moisVoisin(d: Date, n: number): void {
  const j = d.getDate(); d.setDate(1); d.setMonth(d.getMonth() + n);
  d.setDate(Math.min(j, new Date(d.getFullYear(), d.getMonth() + 1, 0).getDate()));
}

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

const num = (k: string): number => { const [y, m, d] = k.split('-').map(Number); return Date.UTC(y, m - 1, d) / 86_400_000; };
export const addDays = (k: string, n: number): string => { const d = parseDay(k); d.setDate(d.getDate() + n); return dayKey(d); };

/** Une occurrence commence-t-elle ce jour-là ? Le 31 (ou le 29 février) se répète le dernier jour des mois plus courts. */
export function startsOn(e: CalEvent, k: string): boolean {
  if (k < e.date || e.skip?.includes(k)) return false;
  if (k === e.date) return true;
  if (!e.repeat || (e.until && k > e.until)) return false;
  const every = Math.max(1, e.every ?? 1), diff = num(k) - num(e.date);
  if (e.repeat === 'day') return diff % every === 0;
  const a = parseDay(e.date), b = parseDay(k), wa = (a.getDay() + 6) % 7, wb = (b.getDay() + 6) % 7;
  if (e.repeat === 'week') return (e.days?.length ? e.days : [wa]).includes(wb) && ((diff + wa - wb) / 7) % every === 0;
  const months = (b.getFullYear() - a.getFullYear()) * 12 + b.getMonth() - a.getMonth();
  if (months % (e.repeat === 'year' ? 12 * every : every)) return false;
  return b.getDate() === Math.min(a.getDate(), new Date(b.getFullYear(), b.getMonth() + 1, 0).getDate());
}

/** L'événement a-t-il lieu ce jour-là (occurrence en cours comprise) ? */
export function occursOn(e: CalEvent, k: string): boolean {
  if (k < e.date) return false;
  const span = e.to && e.to > e.date ? Math.min(366, num(e.to) - num(e.date)) : 0;
  if (!e.repeat) return !e.skip?.includes(e.date) && num(k) - num(e.date) <= span;
  for (let i = 0; i <= span; i++) if (startsOn(e, i ? addDays(k, -i) : k)) return true;
  return false;
}

/** Événements d'un jour, triés par heure (journée entière d'abord). */
export const eventsOn = (evs: CalEvent[], key: string): CalEvent[] =>
  evs.filter((e) => occursOn(e, key)).sort((a, b) => a.time.localeCompare(b.time) || a.title.localeCompare(b.title, 'fr'));

/** Moment du rappel d'un événement, pour l'occurrence du jour `day` (null si aucun). Journée entière : 9 h. */
export function remindAt(e: CalEvent, day = e.date): Date | null {
  if (e.remind == null) return null;
  const d = parseDay(day);
  const [h, mi] = (e.time || '09:00').split(':').map(Number);
  d.setHours(h, mi - e.remind, 0, 0);
  return d;
}

/** Rappels à envoyer maintenant (pas plus d'un jour de retard), avec le jour de l'occurrence ; un seul par événement. */
export function dueReminders(evs: CalEvent[], now: Date): { e: CalEvent; day: string }[] {
  const out: { e: CalEvent; day: string }[] = [], today = dayKey(now);
  for (const e of evs) {
    if (e.remind == null || (!e.repeat && e.done)) continue;
    // De la plus lointaine à la plus proche : la veille d'une occurrence, son rappel peut déjà être dû.
    for (let i = Math.min(60, Math.ceil(e.remind / 1440) + 1); i >= -2; i--) {
      const day = addDays(today, i);
      if ((e.repeat && e.doneOn && day <= e.doneOn) || !startsOn(e, day)) continue;
      const late = now.getTime() - remindAt(e, day)!.getTime();
      if (late >= 0 && late < 86_400_000) { out.push({ e, day }); break; }
    }
  }
  return out;
}

/** Note le rappel de cette occurrence comme envoyé. */
export function markSent(e: CalEvent, day: string): void { if (e.repeat) e.doneOn = day; else e.done = true; }

/** Événement créé, modifié ou importé : un rappel dépassé depuis plus d'une minute n'est pas envoyé. */
export function skipPast(e: CalEvent, now = new Date()): CalEvent {
  const { done: _d, doneOn: _o, ...rest } = e, r: CalEvent = rest;
  if (r.repeat) dueReminders([r], new Date(now.getTime() - 60_000)).forEach((x) => markSent(r, x.day));
  else { const t = remindAt(r); if (t && t.getTime() < now.getTime() - 60_000) r.done = true; }
  return r;
}

export const newId = (): string => Date.now().toString(36) + Math.random().toString(36).slice(2, 7);

export const REMINDERS: [number | null, string][] = [
  [null, 'Aucun rappel'], [0, 'À l’heure'], [5, '5 min avant'], [15, '15 min avant'], [60, '1 h avant'], [1440, 'La veille'],
];

export function remindText(m: number | null): string {
  if (m == null) return '';
  const known = REMINDERS.find(([v]) => v === m)?.[1];
  if (known) return known;
  return m % 1440 === 0 ? `${m / 1440} jours avant` : m % 60 === 0 ? `${m / 60} h avant` : `${m} min avant`;
}

const DAYS = ['lun.', 'mar.', 'mer.', 'jeu.', 'ven.', 'sam.', 'dim.'];
/** « Chaque semaine jusqu'au 3 mars 2027 », vide si l'événement ne se répète pas. */
export function repeatText(e: CalEvent): string {
  if (!e.repeat) return '';
  const n = e.every ?? 1, unit = { day: ['Chaque jour', 'jours'], week: ['Chaque semaine', 'semaines'], month: ['Chaque mois', 'mois'], year: ['Chaque année', 'ans'] }[e.repeat];
  const days = e.repeat === 'week' && e.days?.length ? [...e.days].sort() : [];
  const t = days.join('') === '01234' && n === 1 ? 'Du lundi au vendredi' : (n > 1 ? `Tous les ${n} ${unit[1]}` : unit[0]) + (days.length ? ` (${days.map((d) => DAYS[d]).join(', ')})` : '');
  return t + (e.until ? ` jusqu’au ${parseDay(e.until).toLocaleDateString('fr-FR', { day: 'numeric', month: 'long', year: 'numeric' })}` : '');
}
