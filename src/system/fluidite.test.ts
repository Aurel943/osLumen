import { describe, expect, it } from 'vitest';
import { saccade } from './fluidite';

const geste = (ecart: number, duree: number): number[] => Array(Math.round(duree / ecart)).fill(ecart);
const fois = (n: number, g: number[]): number[][] => Array(n).fill(g);

describe('fluidité de l’affichage', () => {
  it('reconnaît des mouvements lents, courts ou longs', () => {
    expect(saccade(fois(10, geste(60, 240)))).toBe(true);
    expect(saccade(fois(3, geste(50, 5000)))).toBe(true);
  });
  it('laisse les flous à un affichage fluide, même sur un écran à 30 images par seconde', () => {
    expect(saccade([])).toBe(false);
    expect(saccade(fois(30, geste(16.7, 250)))).toBe(false);
    expect(saccade(fois(30, geste(33.4, 250)))).toBe(false);
  });
  it('ne juge pas sur un ou deux gestes, même longs', () => {
    expect(saccade(fois(2, geste(80, 10_000)))).toBe(false);
  });
  it('ignore une image bloquée par l’ouverture d’une appli', () => {
    expect(saccade(fois(20, [600, ...geste(16.7, 200)]))).toBe(false);
  });
  it('ignore un affichage suspendu', () => {
    expect(saccade(fois(50, [5000, 5000]))).toBe(false);
  });
  it('oublie un ralentissement passé', () => {
    expect(saccade([...fois(10, geste(60, 240)), ...fois(12, geste(16.7, 250))])).toBe(false);
  });
});
