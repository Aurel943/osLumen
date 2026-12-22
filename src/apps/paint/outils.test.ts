import { describe, expect, it } from 'vitest';
import { constrain, fill, hexRgb } from './outils';

describe('dessin', () => {
  it('contraint les formes avec Maj', () => {
    expect(constrain({ x: 0, y: 0 }, { x: 10, y: -4 }, 'rect')).toEqual({ x: 10, y: -10 });
    const p = constrain({ x: 0, y: 0 }, { x: 10, y: 1 }, 'line');
    expect([Math.round(p.x), Math.round(p.y)]).toEqual([10, 0]);
  });
  it('remplit une zone fermée sans déborder', () => {
    // Un cadre noir de 5 × 5 sur fond blanc, dans une image de 7 × 7
    const width = 7, height = 7, data = new Uint8ClampedArray(width * height * 4).fill(255);
    const at = (x: number, y: number) => (y * width + x) * 4;
    for (let i = 1; i <= 5; i++) for (const [x, y] of [[i, 1], [i, 5], [1, i], [5, i]]) data.set([0, 0, 0, 255], at(x, y));
    expect(fill({ data, width, height }, 3, 3, hexRgb('#e63946'))).toBe(true);
    const red = [...Array(49).keys()].filter(i => data[i * 4] === 0xe6 && data[i * 4 + 1] === 0x39);
    expect(red).toHaveLength(9);
    expect(fill({ data, width, height }, 3, 3, hexRgb('#e63946'))).toBe(false);
    expect(fill({ data, width, height }, 0, 0, [1, 2, 3])).toBe(true);
    expect(data[at(6, 6)]).toBe(1);
  });
});
