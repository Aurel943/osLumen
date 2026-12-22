import { describe, expect, it } from 'vitest';
import { backupDue, batteryDue, energyDue, inRange } from './regles';

const M = 60_000, base = { screenOff: 10, sleepAfter: 20, locked: false, playing: false };
describe('alimentation', () => {
  it('éteint l’écran, prévient, puis met en veille', () => {
    expect(energyDue(9 * M, base)).toEqual({ off: false, warn: false, sleep: false });
    expect(energyDue(10 * M, base).off).toBe(true);
    expect(energyDue(19.5 * M, base)).toEqual({ off: true, warn: true, sleep: false });
    expect(energyDue(20 * M, base).sleep).toBe(true);
  });
  it('verrouillé : écran éteint après une minute ; « jamais » reste jamais', () => {
    expect(energyDue(1 * M, { ...base, locked: true }).off).toBe(true);
    expect(energyDue(999 * M, { ...base, locked: true, screenOff: 0, sleepAfter: 0 })).toEqual({ off: false, warn: false, sleep: false });
    expect(energyDue(999 * M, { ...base, playing: true }).sleep).toBe(false);
  });
  it('annonce chaque seuil de batterie une seule fois', () => {
    let done = 100;
    const seen = [[50, false], [20, false], [19, false], [10, false], [9, false], [9, true], [18, false]].map(([l, c]) => { const r = batteryDue(l as number, c as boolean, done); done = r.done; return r.alert; });
    expect(seen).toEqual([null, 20, null, 10, null, null, 20]);
  });
});
describe('horaires', () => {
  it('mode nuit, plage qui passe minuit ou non', () => {
    expect(['20:59', '21:00', '23:30', '06:59', '07:00'].map(t => inRange(t, '21:00', '07:00'))).toEqual([false, true, true, true, false]);
    expect(['12:59', '13:00', '14:00'].map(t => inRange(t, '13:00', '14:00'))).toEqual([false, true, false]);
    expect(inRange('10:00', '08:00', '08:00')).toBe(false);
  });
  it('sauvegarde automatique due', () => {
    const j = 86_400_000;
    expect(backupDue(0, 'off', 9 * j)).toBe(false);
    expect(backupDue(0, 'week', 9 * j)).toBe(true);
    expect(backupDue(5 * j, 'week', 9 * j)).toBe(false);
    expect(backupDue(8 * j, 'day', 9 * j)).toBe(true);
  });
});
