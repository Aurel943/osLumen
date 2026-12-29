import { describe, expect, it } from 'vitest';
import { backupDue, batteryDue, energyDue, inRange, placeDue, alerteDisques, ecoDue, horodate, modeVoulu } from './regles';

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
describe('disque', () => {
  it('annonce presque plein, puis plein, sans se répéter', () => {
    let dit = 0;
    const T = 100e9, vus = [50e9, 4.9e9, 5.1e9, 4.9e9, 4e8, 4.5e8, 6e8, 4e8, 2e9, 4e8, 20e9, 1e9].map(l => { const r = placeDue(l, T, dit); dit = r.dit; return r.alert; });
    expect(vus).toEqual([null, 1, null, null, 2, null, null, null, null, 2, null, 1]);
    // Petit disque : pas d'alerte permanente.
    expect(placeDue(3e9, 16e9, 0).alert).toBe(null);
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

describe('matériel', () => {
  it('l’économiseur passe avant le mode Performances', () => {
    expect(modeVoulu(true, true, ['power-saver', 'balanced', 'performance'])).toBe('power-saver');
    expect(modeVoulu(false, true, ['power-saver', 'balanced', 'performance'])).toBe('performance');
    expect(modeVoulu(false, true, ['power-saver', 'balanced'])).toBe('balanced');
  });
  it('active l’économiseur à 20 %, et ne coupe que celui qu’il a activé', () => {
    expect(ecoDue(20, false, false, false, true)).toBe(true);
    expect(ecoDue(21, false, false, false, true)).toBeNull();
    expect(ecoDue(10, false, false, false, false)).toBeNull();
    expect(ecoDue(15, true, true, true, true)).toBe(false);
    expect(ecoDue(15, true, true, false, true)).toBeNull();
  });
  it('signale un disque en danger tous les deux jours, jamais un disque sain', () => {
    const d = 86_400_000, l = [{ id: 'a', etat: 'danger' as const }, { id: 'b', etat: 'bon' as const }, { id: 'c', etat: 'usure' as const }];
    expect(alerteDisques(l, {}, 100 * d).map(x => x.id)).toEqual(['a', 'c']);
    expect(alerteDisques(l, { a: 99 * d, c: 97 * d }, 100 * d)).toEqual([]);
    expect(alerteDisques(l, { a: 98 * d, c: 97 * d }, 100 * d).map(x => x.id)).toEqual(['a']);
  });
});

it('durée d’un enregistrement', () => {
  expect([horodate(7_900), horodate(750_000), horodate(3_725_000)]).toEqual(['0:07', '12:30', '1:02:05']);
});
