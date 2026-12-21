import { describe, expect, it } from 'vitest';
import { dayKey, dueReminders, eventsOn, monthGrid, parseDay, remindAt, type CalEvent } from './events';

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
    expect(dueReminders([a, b, c, d], now)).toEqual([a]);
  });
});
