import { expect, test } from '@playwright/test';
import { demarrer, fenetre, ouvrir } from './aide';

test('téléphone : photo reçue, texte dans les deux sens, fichier envoyé', async ({ page }) => {
  const erreurs = await demarrer(page);
  await ouvrir(page, 'Téléphone');
  const w = fenetre(page, 'Téléphone'), tel = page.frameLocator('.tel iframe');
  await expect(w.locator('.tel-s')).toContainText('est relié');
  await expect(tel.locator('header p')).toHaveText('Connecté');

  // Du téléphone à l'ordinateur : une image de 2,5 Mo, donc plusieurs morceaux.
  const b = Buffer.alloc(2_621_440, 7); b.write('\x89PNG', 0, 'latin1');
  await tel.locator('input[accept]').setInputFiles({ name: 'plage.png', mimeType: 'image/png', buffer: b });
  await expect(tel.locator('#env li')).toContainText('Envoyé · 2,6 Mo');
  await expect(w.locator('li', { hasText: 'plage.png' })).toContainText('Reçu');
  await tel.locator('textarea').fill('https://exemple.fr/recette');
  await tel.locator('form button').click();
  await expect(w.locator('li.txt', { hasText: 'exemple.fr' }).locator('[data-o]')).toBeVisible();

  // De l'ordinateur au téléphone.
  await w.locator('input').fill('Code du portail : 4512'); await w.locator('form button').click();
  await expect(tel.locator('#recu li p')).toHaveText('Code du portail : 4512');
  await w.locator('[data-f]').click();
  await page.locator('.dlg .chp button', { hasText: 'Images' }).click();
  await page.locator('.dlg [data-n="Téléphone"]').click();
  await page.locator('.dlg [data-n="plage.png"]').click();
  const dl = page.waitForEvent('download');
  await tel.locator('#recu li', { hasText: 'plage.png' }).locator('button').click();
  const { size } = await (await import('node:fs/promises')).stat((await (await dl).path())!);
  expect(size).toBe(b.length);
  await expect(w.locator('li', { hasText: 'plage.png' }).filter({ hasText: 'Envoyé' })).toBeVisible();
  expect(erreurs).toEqual([]);
});
