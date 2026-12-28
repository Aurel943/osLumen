import { describe, expect, it } from 'vitest';
import { gain, tientSur, type Mesure, type Modele } from './modele';

const cpu: Mesure = { lecture: 75, ecriture: 6, juste: true };
describe('carte graphique', () => {
  it('compare le temps d’une question courante, pas un seul chiffre', () => {
    expect(gain(cpu, { lecture: 750, ecriture: 60, juste: true })).toBeCloseTo(10);
    // Lit plus vite mais écrit plus lentement, comme beaucoup de puces intégrées : pas de gain.
    expect(gain(cpu, { lecture: 300, ecriture: 4, juste: true })).toBeLessThan(1);
  });
  it('n’est pas retenue si elle échoue, se trompe ou ne mesure rien', () => {
    expect(gain(cpu, null)).toBe(0);
    expect(gain(cpu, { lecture: 900, ecriture: 90, juste: false })).toBe(0);
    expect(gain(cpu, { lecture: 0, ecriture: 0, juste: true })).toBe(0);
  });
  it('doit contenir le modèle entier', () => {
    const m = { taille: 2_740_937_888 } as Modele, c = (go: number) => ({ nom: 'x', memoire: go * 2 ** 30, integree: false });
    expect([2, 3, 4, 8].map(go => tientSur(m, c(go)))).toEqual([false, false, true, true]);
  });
});
