import { beforeEach, expect, it } from 'vitest';
import { S } from '../settings/state';
import { RACCOURCIS, change, donnerTouche, libelle, lireTouche, parTouche, toucheDe } from './raccourcis';

const t = (key: string, code = '', shiftKey = false) => lireTouche({ key, code, shiftKey });
beforeEach(() => { S.raccourcis = {}; });

it('touches d’origine, toutes différentes', () => {
  expect(new Set(RACCOURCIS.map(r => r[1])).size).toBe(RACCOURCIS.length);
  expect([libelle('menu'), libelle('term'), libelle('gauche')]).toEqual(['Ctrl + Alt + Espace', 'Ctrl + Alt + T', 'Ctrl + Alt + ←']);
});
it('nouvelle touche : l’ancienne ne fait plus rien, et le réglage d’origine n’est pas gardé', () => {
  donnerTouche('term', 'x');
  expect([parTouche('x'), parTouche('t'), libelle('term'), change('term')]).toEqual(['term', undefined, 'Ctrl + Alt + X', true]);
  donnerTouche('term', 't');
  expect(S.raccourcis).toEqual({});
});
it('touche déjà prise : les deux raccourcis échangent', () => {
  donnerTouche('files', 't');
  expect([parTouche('t'), parTouche('e')]).toEqual(['files', 'term']);
});
it('raccourci coupé : sa touche redevient libre', () => {
  donnerTouche('monitor', '');
  expect([toucheDe('monitor'), libelle('monitor'), parTouche('m'), parTouche('')]).toEqual(['', '', undefined, undefined]);
  donnerTouche('files', 'm');
  expect(parTouche('m')).toBe('files');
});
it('touches acceptées ou refusées', () => {
  expect([t('x'), t('X', 'KeyX', true), t('é', 'Digit2'), t(' ', 'Space'), t('Home')]).toEqual([{ k: 'x' }, { k: 'x' }, { k: 'é' }, { k: ' ' }, { k: 'home' }]);
  expect([t('Control'), t('Shift', '', true), t('AltGraph')]).toEqual([null, null, null]);
  for (const e of [t('F3'), t('Delete'), t('1', 'Numpad1'), t('2', 'Digit2', true), t('Dead'), t('€')]) expect(e).toHaveProperty('non');
});
