// @vitest-environment jsdom
import { expect, it, vi } from 'vitest';
vi.hoisted(() => { window.matchMedia = (() => ({ matches: false, addEventListener: () => { /* rien */ } })) as never; });
import { datePhoto, mois, parMois } from './dates';
import { centrer, entier, tirer } from '../viewer/cadre';
import { famille, rangees } from '../../shell/touches';
import { coin } from '../../shell/loupe';

it('date d’une photo : son nom, sinon son fichier', () => {
  const d = (n: string) => new Date(datePhoto(n, 5)).toLocaleString('sv');
  expect(d('IMG_20240131_142530.jpg')).toBe('2024-01-31 14:25:30');
  expect(d('PXL_20240131_142530123.jpg')).toBe('2024-01-31 14:25:30');
  expect(d('2023-07-14 09.05.01.png')).toBe('2023-07-14 09:05:01');
  expect(d('Photo du 24-12-2025 à 13.31.05.jpg')).toBe('2025-12-24 13:31:05');
  for (const n of ['IMG_0042.jpg', '20249931.jpg', 'vacances 2024.jpg', '1234567890123.jpg']) expect(datePhoto(n, 5), n).toBe(5);
});
it('rangées par mois, la plus récente d’abord', () => {
  const t = (a: number, m: number, j: number) => ({ date: +new Date(a, m, j) });
  expect(parMois([t(2024, 0, 3), t(2024, 1, 1), t(2024, 0, 9)]).map(([m, l]) => [m, l.map(x => new Date(x.date).getDate())])).toEqual([['Février 2024', [1]], ['Janvier 2024', [9, 3]]]);
  expect(mois(0)).toBe('Sans date');
});
it('recadrage : reste dans l’image et garde les proportions', () => {
  expect(centrer(400, 200, 1)).toEqual({ x: 100, y: 0, w: 200, h: 200 });
  expect(tirer({ x: 10, y: 10, w: 50, h: 50 }, 'm', -99, 999, 400, 200)).toEqual({ x: 0, y: 150, w: 50, h: 50 });
  expect(tirer({ x: 10, y: 10, w: 50, h: 50 }, 'nw', 999, 5, 400, 200)).toEqual({ x: 44, y: 15, w: 16, h: 45 });
  const c = tirer({ x: 100, y: 50, w: 100, h: 100 }, 'se', 500, 0, 400, 200, 1);
  expect(c).toEqual({ x: 100, y: 50, w: 150, h: 150 });
  for (const p of ['n', 's', 'e', 'w', 'ne', 'nw', 'sw', 'se']) for (const r of [0, 1, 16 / 9]) for (const [dx, dy] of [[900, 900], [-900, -900], [7, -3]]) {
    const k = tirer({ x: 100, y: 50, w: 96, h: 54 }, p, dx, dy, 400, 200, r);
    expect(k.x >= -1e-9 && k.y >= -1e-9 && k.x + k.w <= 400 + 1e-9 && k.y + k.h <= 200 + 1e-9 && k.w > 0 && k.h > 0, `${p} ${r} ${dx}`).toBe(true);
    if (r) expect(k.w / k.h).toBeCloseTo(r);
  }
  expect(entier({ x: 399.7, y: -.2, w: 5, h: 500 }, 400, 200)).toEqual({ x: 399, y: 0, w: 1, h: 200 });
});
it('clavier à l’écran : lettres du clavier choisi', () => {
  expect([famille('fr:'), famille('fr:bepo'), famille('ch:fr'), famille('us:intl')]).toEqual(['azerty', 'bepo', 'qwertz', 'qwerty']);
  expect(rangees('fr:', false).map(r => r.join(''))).toEqual(['1234567890', 'éèêëàâçùûôîïœ', 'azertyuiop', 'qsdfghjklm', 'wxcvbn,.\'-']);
  expect(rangees('us:', false)).toHaveLength(4);
  expect(rangees('fr:', true)[1]).toContain('€');
});
it('la loupe change de coin quand la souris approche', () => {
  const c = [{ x: 800, y: 10, w: 200, h: 100 }, { x: 10, y: 10, w: 200, h: 100 }, { x: 800, y: 600, w: 200, h: 100 }];
  expect(coin(0, c, 500, 400, 50, 30)).toBe(0);
  expect(coin(0, c, 900, 130, 50, 30)).toBe(1);
  expect(coin(1, c, 900, 130, 50, 30)).toBe(1);
  expect(coin(1, c, 100, 50, 50, 30)).toBe(0);
});
