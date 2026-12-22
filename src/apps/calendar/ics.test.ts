import { describe, expect, it } from 'vitest';
import { occursOn, startsOn, type CalEvent } from './events';
import { mergeEvents, parseIcs, toIcs } from './ics';

const cal = (...l: string[]) => ['BEGIN:VCALENDAR', 'VERSION:2.0', ...l, 'END:VCALENDAR'].join('\r\n');
const vev = (...l: string[]) => cal('BEGIN:VEVENT', 'UID:u1', ...l, 'END:VEVENT');

describe('import .ics', () => {
  it('lit titre, heure, rappel et lignes repliées', () => {
    const { events: [e] } = parseIcs(vev('SUMMARY:Déjeuner\\, chez Léa et ', ' Paul', 'DTSTART:20261224T123000', 'DTEND:20261224T140000', 'BEGIN:VALARM', 'TRIGGER:-PT15M', 'END:VALARM'));
    expect(e).toMatchObject({ uid: 'u1', title: 'Déjeuner, chez Léa et Paul', date: '2026-12-24', time: '12:30', remind: 15 });
    expect(e.to).toBeUndefined();
  });
  it('convertit les fuseaux', () => {
    const at = (l: string) => { const e = parseIcs(vev(l)).events[0], [h, m] = e.time.split(':').map(Number), [y, mo, d] = e.date.split('-').map(Number); return new Date(y, mo - 1, d, h, m).toISOString(); };
    expect(at('DTSTART:20261224T123000Z')).toBe('2026-12-24T12:30:00.000Z');
    expect(at('DTSTART;TZID=Europe/Paris:20261224T123000')).toBe('2026-12-24T11:30:00.000Z');
    expect(at('DTSTART;TZID="America/New_York":20260701T090000')).toBe('2026-07-01T13:00:00.000Z');
  });
  it('journées entières et plusieurs jours', () => {
    expect(parseIcs(vev('DTSTART;VALUE=DATE:20261224', 'DTEND;VALUE=DATE:20261225')).events[0].to).toBeUndefined();
    expect(parseIcs(vev('DTSTART;VALUE=DATE:20261224', 'DTEND;VALUE=DATE:20261228')).events[0]).toMatchObject({ time: '', to: '2026-12-27', title: 'Sans titre' });
  });
  it('répétitions, exceptions et occurrences déplacées', () => {
    const r = parseIcs(cal('BEGIN:VEVENT', 'UID:s', 'SUMMARY:Cours', 'DTSTART:20261221T100000', 'RRULE:FREQ=WEEKLY;BYDAY=MO,WE;COUNT=4', 'EXDATE:20261223T100000', 'END:VEVENT',
      'BEGIN:VEVENT', 'UID:s', 'SUMMARY:Cours déplacé', 'RECURRENCE-ID:20261228T100000', 'DTSTART:20261229T110000', 'END:VEVENT'));
    const [s, m] = r.events;
    expect(s).toMatchObject({ repeat: 'week', days: [0, 2], until: '2026-12-30', skip: ['2026-12-23', '2026-12-28'] });
    expect(['2026-12-21', '2026-12-23', '2026-12-28', '2026-12-30', '2027-01-04'].map(k => startsOn(s, k))).toEqual([true, false, false, true, false]);
    expect(m).toMatchObject({ date: '2026-12-29', time: '11:00', uid: 's#2026-12-28' });
    const p = parseIcs(vev('DTSTART:20261208T100000', 'RRULE:FREQ=MONTHLY;BYDAY=2TU'));
    expect([p.partial, p.events[0].repeat]).toEqual([1, undefined]);
  });
  it('refuse un autre fichier et ignore les lignes abîmées', () => {
    expect(() => parseIcs('bonjour')).toThrow();
    expect(parseIcs(vev('DTSTART:pas une date', 'n’importe quoi')).events).toEqual([]);
  });
});

describe('export .ics', () => {
  const evs: CalEvent[] = [
    { id: 'a', date: '2026-12-24', time: '18:00', title: 'Réveillon ; chez nous, très très très très longtemps, avec toute la famille réunie', remind: 60 },
    { id: 'b', date: '2026-12-31', time: '', title: 'Loyer', remind: null, repeat: 'month', until: '2027-12-31', skip: ['2027-02-28'] },
    { id: 'c', date: '2026-12-26', time: '', to: '2027-01-02', title: 'Vacances', remind: null },
    { id: 'd', date: '2024-02-29', time: '09:00', title: 'Bissextile', remind: null, repeat: 'year' },
    { id: 'e', date: '2026-12-21', time: '08:30', title: 'Travail', remind: 5, repeat: 'week', days: [0, 1, 2, 3, 4], every: 2 }
  ];
  it('se relit à l’identique', () => {
    const t = toIcs(evs);
    expect(t.split('\r\n').every(l => new TextEncoder().encode(l).length <= 75)).toBe(true);
    const back = parseIcs(t);
    expect(back.partial).toBe(0);
    expect(back.events.map(({ id: _i, uid: _u, ...e }) => e)).toEqual(evs.map(({ id: _i, ...e }) => e));
    expect(occursOn(back.events[2], '2027-01-02')).toBe(true);
  });
  it('réimporter met à jour sans doubler', () => {
    const r = mergeEvents(evs, parseIcs(toIcs(evs)).events);
    expect([r.added, r.updated, r.events.length]).toEqual([0, 5, 5]);
    expect(r.events.map(e => e.id)).toEqual(['a', 'b', 'c', 'd', 'e']);
  });
});
