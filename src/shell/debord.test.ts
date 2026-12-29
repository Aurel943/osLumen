import { expect, it } from 'vitest';
import { montres } from './debord';
import { surAccent } from '../settings/lisible';
import { ACC } from '../settings/state';

it('barre : tout est montré quand la place suffit, ou n’est pas mesurée', () => {
  expect(montres(4, 4 * 46 - 2, 3).size).toBe(4);
  expect(montres(4, 0, -1).size).toBe(4);
});
it('barre trop courte : les derniers sont cachés, une place reste pour « Autres applis »', () => {
  expect([...montres(10, 5 * 46, 1)]).toEqual([0, 1, 2, 3]);
  expect([...montres(10, 5 * 46, -1)]).toEqual([0, 1, 2, 3]);
});
it('barre trop courte : l’appli active reste visible', () => {
  expect([...montres(10, 5 * 46, 8)]).toEqual([0, 1, 2, 8]);
  expect([...montres(10, 10, 8)]).toEqual([8]);
});
it('texte sur la couleur choisie : foncé sur les couleurs claires, toujours lisible', () => {
  expect(surAccent('#ff7a59')).toBe('#1b1d21');
  expect(surAccent('#d9a400')).toBe('#1b1d21');
  expect(surAccent('#3d8bfd')).toBe('#ffffff');
  expect(ACC.map(surAccent).every(c => c === '#ffffff' || c === '#1b1d21')).toBe(true);
});
