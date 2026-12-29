import { describe, expect, it } from 'vitest';
import { dayKey, dueReminders, occursOn, repeatText, skipPast, startsOn, eventsOn, monthGrid, parseDay, remindAt, type CalEvent, moisVoisin } from './events';

const ev = (o: Partial<CalEvent>): CalEvent => ({ id: Math.random().toString(36), date: '2026-12-21', time: '', title: 'x', remind: null, ...o });

describe('calendrier', () => {
  it('convertit les jours', () => {
    expect(dayKey(new Date(2026, 0, 5))).toBe('2026-01-05');
    expect(dayKey(parseDay('2026-12-21'))).toBe('2026-12-21');
  });

  it('grille du mois commençant le lundi', () => {
    const g = monthGrid(2026, 11); // décembre 2026 : le 1er est un mardi
    expect(g).toHaveLength(42);
    expect(g[0].key).toBe('2026-11-30');
    expect(g[0].out).toBe(true);
    expect(g[1].key).toBe('2026-12-01');
    expect(g.filter((c) => !c.out)).toHaveLength(31);
    expect(g.every((c, i) => (c.date.getDay() + 6) % 7 === i % 7)).toBe(true);
  });

  it('trie les événements du jour', () => {
    const evs = [ev({ time: '14:00', title: 'B' }), ev({ time: '', title: 'Toute la journée' }), ev({ time: '09:30', title: 'A' }), ev({ date: '2026-12-22', title: 'Autre' })];
    expect(eventsOn(evs, '2026-12-21').map((e) => e.title)).toEqual(['Toute la journée', 'A', 'B']);
  });

  it('calcule le moment du rappel', () => {
    expect(remindAt(ev({}))).toBeNull();
    expect(remindAt(ev({ time: '10:00', remind: 15 }))).toEqual(new Date(2026, 11, 21, 9, 45));
    expect(remindAt(ev({ time: '', remind: 0 }))).toEqual(new Date(2026, 11, 21, 9, 0));
    expect(remindAt(ev({ time: '08:00', remind: 1440 }))).toEqual(new Date(2026, 11, 20, 8, 0));
  });

  it('ne renvoie que les rappels échus, non envoyés et récents', () => {
    const now = new Date(2026, 11, 21, 10, 0);
    const a = ev({ time: '10:05', remind: 5 });
    const b = ev({ time: '10:30', remind: 15 });
    const c = ev({ time: '10:00', remind: 0, done: true });
    const d = ev({ date: '2026-12-19', time: '10:00', remind: 0 });
    expect(dueReminders([a, b, c, d], now)).toEqual([{ e: a, day: a.date }]);
  });

  it('répète chaque semaine, chaque mois et chaque année', () => {
    const on = (o: Partial<CalEvent>, ...k: string[]) => k.map((x) => startsOn(ev(o), x));
    expect(on({ repeat: 'week' }, '2026-12-14', '2026-12-28', '2026-12-29')).toEqual([false, true, false]);
    expect(on({ repeat: 'week', every: 2 }, '2026-12-28', '2027-01-04')).toEqual([false, true]);
    expect(on({ repeat: 'week', days: [0, 1, 2, 3, 4] }, '2026-12-25', '2026-12-26', '2026-12-28')).toEqual([true, false, true]);
    expect(on({ date: '2026-12-31', repeat: 'month' }, '2027-01-31', '2027-02-28', '2027-03-28', '2027-04-30')).toEqual([true, true, false, true]);
    expect(on({ date: '2024-02-29', repeat: 'year' }, '2025-02-28', '2028-02-28', '2028-02-29')).toEqual([true, false, true]);
    expect(on({ repeat: 'day', until: '2026-12-23', skip: ['2026-12-22'] }, '2026-12-22', '2026-12-23', '2026-12-24')).toEqual([false, true, false]);
  });

  it('couvre les événements de plusieurs jours, passage à l’heure d’été compris', () => {
    const e = ev({ date: '2027-03-27', to: '2027-03-29' });
    expect(['2027-03-26', '2027-03-27', '2027-03-28', '2027-03-29', '2027-03-30'].map((k) => occursOn(e, k))).toEqual([false, true, true, true, false]);
    expect(occursOn({ ...e, repeat: 'month' }, '2027-04-29')).toBe(true);
  });

  it('rappelle chaque occurrence une fois', () => {
    const e = ev({ time: '08:00', remind: 1440, repeat: 'day' });
    const now = new Date(2026, 11, 21, 8, 0);
    expect(dueReminders([e], now).map((x) => x.day)).toEqual(['2026-12-22']);
    expect(dueReminders([{ ...e, doneOn: '2026-12-22' }], now)).toEqual([]);
    expect(dueReminders([{ ...e, doneOn: '2026-12-22' }], new Date(2026, 11, 22, 8, 0)).map((x) => x.day)).toEqual(['2026-12-23']);
    expect(dueReminders([skipPast(e, new Date(2026, 11, 22, 9, 0))], new Date(2026, 11, 22, 9, 0))).toEqual([]);
    expect(skipPast(ev({ time: '10:00', remind: 0, done: true }), now).done).toBeUndefined();
  });

  it('mois voisin : jamais un mois sauté', () => {
    const de = (k: string, n: number) => { const d = parseDay(k); moisVoisin(d, n); return dayKey(d); };
    expect([de('2027-01-31', 1), de('2028-01-31', 1), de('2027-03-31', -1), de('2027-12-15', 1)]).toEqual(['2027-02-28', '2028-02-29', '2027-02-28', '2028-01-15']);
  });

  it('décrit la répétition', () => {
    expect(repeatText(ev({}))).toBe('');
    expect(repeatText(ev({ repeat: 'week', days: [4, 0, 1, 2, 3] }))).toBe('Du lundi au vendredi');
    expect(repeatText(ev({ repeat: 'month', every: 3, until: '2027-03-01' }))).toBe('Tous les 3 mois jusqu’au 1 mars 2027');
  });
});
