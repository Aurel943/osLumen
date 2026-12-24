import { describe, expect, it } from 'vitest';
import { duree, parJour, plage } from './journal';

const t = (j: number, h: number, m = 0) => new Date(2026, 4, j, h, m).getTime();
const u = (d: number, f: number, vif = false) => ({ app: 'a', quoi: 'micro' as const, debut: d, fin: f, vif });
describe('journal de confidentialité', () => {
  it('dit les heures simplement', () => {
    expect(plage(u(t(3, 14, 2), t(3, 14, 35)))).toBe('14:02 – 14:35');
    expect(plage(u(t(3, 9), t(3, 9) + 5000))).toBe('9:00');
    expect(plage(u(t(3, 9), t(3, 10), true))).toBe('depuis 9:00');
    expect([duree(20_000), duree(33 * 60_000), duree(65 * 60_000)]).toEqual(['moins d’une minute', '33 min', '1 h 05']);
  });
  it('range par jour, du plus récent au plus ancien', () => {
    const l = parJour([u(t(1, 8), t(1, 9)), u(t(3, 8), t(3, 9)), u(t(2, 23, 50), t(3, 0, 10)), u(t(3, 10), t(3, 11))], t(3, 12));
    expect(l.map(([j, x]) => [j, x.length])).toEqual([['Aujourd’hui', 2], ['Hier', 1], ['Vendredi 1 mai', 1]]);
    expect(l[0][1][0].debut).toBe(t(3, 10));
  });
});
