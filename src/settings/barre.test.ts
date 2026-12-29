import { afterEach, expect, it } from 'vitest';
import { BORD, duBord, margesApplis, marges, mesures, placeBarre, pres } from './barre';
import { DEFAULTS, S, type BarrePlace, type BarreTaille } from './state';

afterEach(() => { Object.assign(S, DEFAULTS); });

it('barre : la place n’est prise que sur son bord', () => {
  expect(marges(48, 'bas')).toEqual({ haut: 0, droite: 0, bas: 48, gauche: 0 });
  expect(marges(60, 'gauche')).toEqual({ haut: 0, droite: 0, bas: 0, gauche: 60 });
});
it('barre masquée : les autres applis ne laissent que le bord sensible', () => {
  S.barrePlace = 'haut'; S.barreTaille = 'grande';
  expect(margesApplis().haut).toBe(60);
  S.barreAuto = true;
  expect(margesApplis()).toEqual({ haut: BORD, droite: 0, bas: 0, gauche: 0 });
});
it('barre : un réglage inconnu (sauvegarde plus récente) revient à l’origine', () => {
  S.barrePlace = 'milieu' as BarrePlace; S.barreTaille = 'géante' as BarreTaille;
  expect(placeBarre()).toBe('bas');
  expect(mesures().barre).toBe(48);
});
it('menu ouvert depuis la barre : vers l’intérieur de l’écran', () => {
  const r = { left: 100, top: 700, right: 140, bottom: 740 };
  expect(pres(r)).toEqual({ x: 100, y: 694, dessus: true });
  S.barrePlace = 'haut'; expect(pres(r)).toEqual({ x: 100, y: 746, dessus: false });
  S.barrePlace = 'gauche'; expect(pres(r)).toEqual({ x: 146, y: 700, dessus: false });
});
it('distance au bord où est la barre', () => {
  expect(duBord('bas', 5, 799, 1280, 800)).toBe(0);
  expect(duBord('haut', 5, 2, 1280, 800)).toBe(2);
  expect(duBord('droite', 1279, 5, 1280, 800)).toBe(0);
  expect(duBord('gauche', 30, 5, 1280, 800)).toBe(30);
});
