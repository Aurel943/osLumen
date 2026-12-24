// @vitest-environment jsdom
import { beforeEach, describe, expect, it, vi } from 'vitest';

const annonce = vi.fn();
vi.mock('../../shell/toast', () => ({ annonce }));
const { checkReminders, loadEvents, saveEvents } = await import('./store');

describe('rappels du calendrier', () => {
  beforeEach(() => { localStorage.clear(); annonce.mockClear(); });

  it('envoie un rappel échu une seule fois', () => {
    saveEvents([
      { id: 'a', date: '2026-12-21', time: '10:05', title: 'Réunion', remind: 5 },
      { id: 'b', date: '2026-12-22', time: '08:00', title: 'Train', remind: 1440 },
      { id: 'c', date: '2026-12-21', time: '18:00', title: 'Plus tard', remind: 15 }
    ]);
    const now = new Date(2026, 11, 21, 10, 1);
    checkReminders(now);
    expect(annonce.mock.calls).toEqual([['Calendrier', 'Réunion', 'Aujourd’hui à 10 h 05'], ['Calendrier', 'Train', 'Demain à 08 h 00']]);
    expect(loadEvents().filter(e => e.done).map(e => e.id)).toEqual(['a', 'b']);
    checkReminders(now);
    expect(annonce).toHaveBeenCalledTimes(2);
  });

  it('ignore un stockage abîmé', () => {
    localStorage.setItem('lumen.events', '{"x":1}');
    expect(loadEvents()).toEqual([]);
  });
});
