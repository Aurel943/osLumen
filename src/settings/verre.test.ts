import { describe, expect, it } from 'vitest';
import { cadrer, depolir, taille } from './verre';

const uni = (n: number, c: number[]) => Uint8ClampedArray.from(Array.from({ length: n }, () => c).flat());

describe('verre dépoli', () => {
  it('reste une petite image, au flou proportionné', () => {
    expect(taille(1280, 752)).toEqual({ w: 128, h: 75, sigma: 3 });
    const k = taille(3840, 2160);
    expect([k.w, k.h, k.sigma]).toEqual([192, 108, 1.5]);
    expect(taille(3, 3)).toMatchObject({ w: 1, h: 1 });
  });
  it('montre la même partie du fond que « cover »', () => {
    expect(cadrer(1600, 900, 160, 90)).toEqual([0, 0, 160, 90]);
    expect(cadrer(1600, 900, 90, 90)).toEqual([-35, 0, 160, 90]);
    expect(cadrer(900, 1600, 90, 90)).toEqual([0, -35, 90, 160]);
  });
  it('laisse un fond uni tel quel, jusqu’aux bords', () => {
    const p = uni(35, [120, 120, 120, 255]); depolir(p, 7, 5, 3);
    expect(p).toEqual(uni(35, [120, 120, 120, 255]));
  });
  it('avive les couleurs comme le filtre CSS', () => {
    const p = uni(4, [11, 61, 58, 255]); depolir(p, 2, 2, 1, 1.4);
    expect([...p.slice(0, 4)]).toEqual([0, 65, 61, 255]);
  });
  it('étale un bord net, sans déborder d’un côté à l’autre', () => {
    const p = new Uint8ClampedArray(40 * 4); for (let i = 0; i < 40; i++) p.fill(i < 20 ? 0 : 200, i * 4, i * 4 + 3);
    depolir(p, 40, 1, 3);
    const g = Array.from({ length: 40 }, (_, i) => p[i * 4]);
    expect([g[0], g[39]]).toEqual([0, 200]);
    expect(g[19]).toBeGreaterThan(70); expect(g[20]).toBeLessThan(130);
    expect(g).toEqual([...g].sort((a, b) => a - b));
  });
});
