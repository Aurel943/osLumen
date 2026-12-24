import { expect, test, type Page } from '@playwright/test';
import { demarrer, fenetre, ouvrir } from './aide';

const ecrire = (page: Page, t: string) => page.evaluate(async t => { const m = '/src/fs/index.ts'; const { fs } = await import(m); await fs().writeText(['Documents', 'lettre.txt'], t); }, t);

test('versions : revenir en arrière, annuler, récupérer un fichier disparu', async ({ page }) => {
  await page.clock.setFixedTime(new Date('2026-05-12T09:00:00+02:00'));
  const erreurs = await demarrer(page);
  await ecrire(page, 'Cher Paul,\nÀ lundi.'); await page.clock.setFixedTime(new Date('2026-05-13T11:00:00+02:00'));
  await ecrire(page, 'Cher Paul,\nÀ mardi.'); await page.clock.setFixedTime(new Date('2026-05-13T13:00:00+02:00'));
  await ecrire(page, 'Cher Paul,\nÀ mercredi.\nZoé');
  await ouvrir(page, 'Fichiers');
  const f = fenetre(page, /Fichiers|Bureau|Documents|Local/).first();
  await f.locator('.fside button', { hasText: 'Documents' }).click();
  await f.locator('.fi', { hasText: 'lettre.txt' }).click({ button: 'right' });
  await page.locator('#ctx button', { hasText: 'Versions précédentes' }).click();
  const w = fenetre(page, 'Versions de');
  await expect(w.locator('.ver-q')).toContainText('Maintenant');
  await expect(w.locator('header small')).toContainText('3 sur 3');
  await w.locator('input[type=range]').fill('0');
  await expect(w.locator('.ver-q')).toHaveText('Hier à 9:00');
  await expect(w.locator('.ver-a .alors').last()).toHaveText('À lundi.');
  await expect(w.locator('.ver-a .depuis').last()).toHaveText('Zoé');
  await w.locator('[data-r]').click();
  await expect(w.locator('header small')).toContainText('4 sur 4');
  await expect(w.locator('.ver-a')).toContainText('À lundi.');
  await page.locator('.toast', { hasText: 'Version remise en place' }).click();
  await expect(w.locator('.ver-a')).toContainText('À mercredi.');
  await w.locator('input[type=range]').fill('1');
  await w.locator('[data-c]').click();
  await expect(f.locator('.fi', { hasText: 'lettre (13 mai 11 h 00).txt' })).toBeVisible();

  // Supprimé, corbeille vidée : la dernière version est encore là.
  await page.evaluate(async () => { const m = '/src/fs/index.ts'; const { fs } = await import(m); await fs().remove(['Documents', 'lettre.txt']); await fs().bin.empty(); });
  await w.locator('.tb button').last().click();
  await f.locator('.fgrid').click({ button: 'right', position: { x: 300, y: 250 } });
  await page.locator('#ctx button', { hasText: 'Fichiers disparus' }).click();
  const d = fenetre(page, 'Fichiers disparus');
  await d.locator('li', { hasText: 'lettre.txt' }).locator('[data-r]').click();
  await expect(d.locator('.ver-v')).toBeVisible();
  await expect(f.locator('.fi', { hasText: 'lettre.txt' })).toBeVisible();
  expect(erreurs).toEqual([]);
});
