import { describe, expect, it } from 'vitest';
import { calculer } from './calcul';

describe('calculer', () => {
  it('respecte les priorités, les parenthèses et la virgule', () => {
    expect(calculer('2+3*4')).toBe(14);
    expect(calculer('12,5 × (3 + 4)')).toBe(87.5);
    expect(calculer('2^3^2')).toBe(512);
    expect(calculer('-3+5')).toBe(2);
    expect(calculer('10 / 4 =')).toBe(2.5);
    expect(calculer('0,1+0,2')).toBe(0.3);
  });
  it('comprend les pourcentages', () => {
    expect(calculer('20 % de 80')).toBe(16);
    expect(calculer('200 + 10 %')).toBe(220);
    expect(calculer('50%')).toBe(0.5);
  });
  it('laisse tranquille ce qui n’est pas un calcul', () => {
    for (const s of ['', '42', '-5', 'notes', '2+', '(3+4', '1..2+3', '5/0', '3 fois 4', '...']) expect(calculer(s), s).toBeNull();
  });
});
