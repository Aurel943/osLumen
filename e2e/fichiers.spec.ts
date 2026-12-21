import { expect, test } from '@playwright/test';
import { demarrer, fenetre, ouvrir } from './aide';

test('fichiers : créer, renommer, supprimer vers la corbeille, puis restaurer', async ({ page }) => {
  const erreurs = await demarrer(page);
  await ouvrir(page, 'Fichiers');
  const w = fenetre(page, 'Fichiers');
  await expect(w).toBeVisible();

  // Nouveau dossier
  await w.locator('[data-a="dir"]').click();
  await page.locator('.dlg input').fill('Projet test');
  await page.locator('.dlg .pri').click();
  await expect(w.locator('.fi[data-n="Projet test"]')).toBeVisible();

  // Renommer
  await w.locator('.fi[data-n="Projet test"]').click();
  await w.locator('[data-a="ren"]').click();
  await page.locator('.dlg input').fill('Projet renommé');
  await page.locator('.dlg .pri').click();
  await expect(w.locator('.fi[data-n="Projet renommé"]')).toBeVisible();

  // Supprimer : une confirmation, puis la corbeille
  await w.locator('.fi[data-n="Projet renommé"]').click();
  await w.locator('[data-a="del"]').click();
  await expect(page.locator('.dlg')).toBeVisible();
  await page.locator('.dlg .pri').click();
  await expect(w.locator('.fi[data-n="Projet renommé"]')).toHaveCount(0);

  // Corbeille : restaurer à l'emplacement d'origine
  await ouvrir(page, 'Corbeille');
  const c = fenetre(page, 'Corbeille');
  const ligne = c.locator('tr[data-id]', { hasText: 'Projet renommé' });
  await expect(ligne).toBeVisible();
  await ligne.click();
  await c.locator('[data-a="restore"]').click();
  await expect(ligne).toHaveCount(0);
  await fenetre(page, 'Fichiers').first().locator('.tb').click();
  await expect(w.locator('.fi[data-n="Projet renommé"]')).toBeVisible();
  expect(erreurs).toEqual([]);
});
