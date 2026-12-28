import { expect, test } from 'vitest';
import { rangees } from './rangees';

test('hauteurs estimées, puis mesurées', () => {
  const r = rangees(10, 100);
  expect([r.haut(0), r.haut(3), r.haut(10), r.haut(99)]).toEqual([0, 300, 1000, 1000]);
  r.noter(2, [50, 150.5]);
  expect([r.haut(2), r.haut(3), r.haut(4), r.haut(10)]).toEqual([200, 250, 400.5, 1000.5]);
  // Une nouvelle estimation ne touche pas aux rangées mesurées.
  r.estimation = 10;
  expect([r.haut(2), r.haut(4), r.haut(10)]).toEqual([20, 220.5, 280.5]);
});

test('retrouve la rangée d’après la hauteur, bords compris', () => {
  const r = rangees(5, 10);
  r.noter(1, [30]);
  expect([-5, 0, 9.9, 10, 39, 40, 59, 60, 1e9].map(r.a)).toEqual([0, 0, 0, 1, 1, 2, 3, 4, 4]);
  for (let i = 0; i < 5; i++) expect(r.a(r.haut(i))).toBe(i);
});

test('liste vide, et mesures au-delà de la fin ignorées', () => {
  const v = rangees(0, 10);
  expect([v.haut(0), v.a(50)]).toEqual([0, 0]);
  const r = rangees(2, 10);
  r.noter(1, [20, 99]);
  expect(r.haut(2)).toBe(30);
});
