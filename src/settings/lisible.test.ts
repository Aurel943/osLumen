// @vitest-environment jsdom
import { expect, it } from 'vitest';
import { ACC, DEFAULTS, S, loadSettings } from './state';
import { store } from '../core/store';
import { accentTexte, accentVisible, contraste, depuisTSC, lireCouleur, surAccent, versTSC } from './lisible';

const FOND = { clair: '#f0f1f4', sombre: '#292b30' };
const toutes = Array.from({ length: 512 }, (_, i) => '#' + [i >> 6, i >> 3 & 7, i & 7].map(v => Math.round(v * 255 / 7).toString(16).padStart(2, '0')).join(''));

it('n’importe quelle couleur : boutons visibles et textes lisibles, en clair comme en sombre', () => {
  for (const c of toutes) for (const sombre of [false, true]) {
    const f = sombre ? FOND.sombre : FOND.clair, v = accentVisible(c, sombre);
    expect(contraste(v, f), c).toBeGreaterThanOrEqual(1.6);
    expect(contraste(surAccent(v), v), c).toBeGreaterThanOrEqual(3);
    expect(contraste(accentTexte(c, sombre), f), c).toBeGreaterThanOrEqual(4.5);
  }
});
it('les couleurs proposées ne sont jamais retouchées', () => {
  for (const c of ACC) for (const sombre of [false, true]) expect(accentVisible(c, sombre)).toBe(c);
});
it('teinte, saturation, clarté : aller et retour', () => {
  for (const c of toutes) expect(depuisTSC(versTSC(c))).toBe(c);
});
it('code tapé à la main', () => {
  expect([' #F75 ', '3d8bfd', '#3D8BFD', '', '#12345', 'rouge'].map(lireCouleur)).toEqual(['#ff7755', '#3d8bfd', '#3d8bfd', null, null, null]);
});
it('réglages abîmés : couleur d’origine', () => {
  store.set('set', { accent: 'red;x', couleurs: ['#123456', '"><b>', 3], raccourcis: null }); loadSettings();
  expect([S.accent, S.couleurs, S.raccourcis]).toEqual([DEFAULTS.accent, ['#123456'], {}]);
  store.clear(); loadSettings();
});
