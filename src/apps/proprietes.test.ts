// @vitest-environment jsdom
import { expect, it } from 'vitest';
import { contenu, taille, total } from './proprietes';
import { createBrowserFS } from '../fs/browser';
import { couvrir } from '../settings/image';

const m = (taille: number, fichiers: number, dossiers = 0, partiel = false) => ({ taille, fichiers, dossiers, partiel, cree: 1, modifie: 1 });
it('résume un fichier, un dossier ou une sélection', () => {
  expect(contenu(m(0, 0))).toBe('Vide');
  expect(contenu(m(5, 1, 2))).toBe('1 fichier, 2 dossiers');
  expect(total([m(5, 1), m(7, 2, 1, true)])).toMatchObject({ taille: 12, fichiers: 3, dossiers: 1, partiel: true });
  expect(taille(m(2048, 1, 0, true))).toMatch(/^Plus de .*octets\)$/);
});
it('compte tout ce que contient un dossier du site', async () => {
  const f = createBrowserFS();
  await f.mkdir(['Documents', 'a']); await f.mkdir(['Documents', 'a', 'b']); await f.writeText(['Documents', 'a', 'b', 'x.txt'], '12345');
  expect(await f.measure(['Documents', 'a'])).toMatchObject({ taille: 5, fichiers: 1, dossiers: 1, partiel: false });
});
it('réduit une photo sans la déformer ni l’agrandir', () => {
  expect(couvrir(8000, 6000, 3840, 2160)).toEqual([3840, 2880]);
  expect(couvrir(800, 600, 3840, 2160)).toEqual([800, 600]);
});
