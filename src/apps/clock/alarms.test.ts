// @vitest-environment jsdom
import { beforeEach, describe, expect, it } from 'vitest';
import { alarmDue, arm, daysText, loadAlarms, saveAlarms, takeDue, type Alarm } from './alarms';

const al = (o: Partial<Alarm> = {}): Alarm => ({ id: 'a', time: '07:30', days: [], label: '', on: true, ...o });
const mardi = (h: number, m: number) => new Date(2026, 11, 22, h, m);

describe('alarmes', () => {
  beforeEach(() => localStorage.clear());
  it('sonne à l’heure, ou avec un petit retard', () => {
    expect(alarmDue(al(), mardi(7, 29))).toBe(false);
    expect(alarmDue(al(), mardi(7, 30))).toBe(true);
    expect(alarmDue(al(), mardi(7, 38))).toBe(true);
    expect(alarmDue(al(), mardi(7, 41))).toBe(false);
    expect(alarmDue(al({ on: false }), mardi(7, 30))).toBe(false);
    expect(alarmDue(al({ days: [0, 2] }), mardi(7, 30))).toBe(false);
    expect(alarmDue(al({ days: [1] }), mardi(7, 30))).toBe(true);
  });
  it('une heure déjà passée attend le lendemain', () => {
    expect(alarmDue(arm(al(), mardi(7, 31)), mardi(7, 32))).toBe(false);
    expect(alarmDue(arm(al(), mardi(7, 31)), new Date(2026, 11, 23, 7, 30))).toBe(true);
    expect(alarmDue(arm(al(), mardi(7, 0)), mardi(7, 30))).toBe(true);
  });
  it('ne sonne qu’une fois, et s’éteint si elle ne se répète pas', () => {
    saveAlarms([al(), al({ id: 'b', days: [1] })]);
    expect(takeDue(mardi(7, 30)).map(a => a.id)).toEqual(['a', 'b']);
    expect(takeDue(mardi(7, 31))).toEqual([]);
    expect(loadAlarms().map(a => a.on)).toEqual([false, true]);
  });
  it('décrit les jours', () => {
    expect([[], [4, 0, 1, 2, 3], [5, 6], [0, 2]].map(daysText)).toEqual(['Une seule fois', 'Du lundi au vendredi', 'Le week-end', 'lun. mer.']);
  });
});

it('une alarme pour un jour précis attend ce jour', () => {
  const now = new Date(2026, 11, 29, 6, 0), a = arm({ id: 'x', time: '08:00', days: [], label: '', on: true, date: '2027-01-02' }, now);
  expect(alarmDue(a, new Date(2026, 11, 30, 8, 0))).toBe(false);
  expect(alarmDue(a, new Date(2027, 0, 2, 8, 1))).toBe(true);
  // Remise en marche après coup : au prochain passage de l'heure.
  expect(arm(a, new Date(2027, 0, 3, 6, 0)).date).toBeUndefined();
});
