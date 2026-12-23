import { expect, it } from 'vitest';
import { fit, thumbKey, thumbOf } from './vignettes';

it('réduit sans déformer ni agrandir', () => {
  expect(fit(4000, 3000)).toEqual([160, 120]);
  expect(fit(1000, 4000)).toEqual([40, 160]);
  expect(fit(20, 10)).toEqual([20, 10]);
  expect(fit(100_000, 10)).toEqual([160, 1]);
});
it('distingue deux versions d’un même fichier', () => {
  expect(thumbKey(['a', 'b.png'], 1, 2)).not.toBe(thumbKey(['a', 'b.png'], 2, 2));
  expect(thumbOf('inconnu')).toBe('');
});
