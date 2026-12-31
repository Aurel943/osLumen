import { expect, test } from '@playwright/test';
import { demarrer, fenetre, ouvrir } from './aide';

/** Dossiers système dans Fichiers : on regarde et on copie, rien ne s'y change. */
test('Fichiers : parcourir le système, lire un réglage et en garder une copie', async ({ page }) => {
  const erreurs = await demarrer(page);
  await ouvrir(page, 'Fichiers');
  const w = page.locator('.win').filter({ has: page.locator('.fx') });
  await w.getByRole('button', { name: 'Dossiers système' }).click();
  await expect(w.locator('.fro')).toBeVisible();
  await expect(w.locator('[data-a=dir]')).toBeHidden();
  await w.getByRole('button', { name: 'Réglages (etc)' }).click();
  await w.locator('.fi[data-n=fstab]').click();
  // Suppr, F2 et Ctrl + Maj + N ne font rien ici.
  await page.keyboard.press('Delete'); await page.keyboard.press('F2'); await page.keyboard.press('Control+Shift+N');
  await expect(page.locator('.dlg')).toHaveCount(0);
  await w.locator('.fi[data-n=fstab]').click({ button: 'right' });
  await expect(page.locator('#ctx')).toContainText('Copier le chemin');
  await expect(page.locator('#ctx')).not.toContainText('Supprimer');
  await page.keyboard.press('Escape');
  await w.locator('.fi[data-n=fstab]').click();
  await page.keyboard.press('Control+X');
  await w.locator('.fside [data-k]', { hasText: 'Documents' }).click();
  await expect(w.locator('.fro')).toBeHidden();
  await w.locator('.fgrid').click({ position: { x: 5, y: 200 } });
  await page.keyboard.press('Control+V');
  await expect(w.locator('.fi[data-n=fstab]')).toBeVisible();
  // Coupé ou copié, l'original reste en place.
  await w.locator('[data-a=prec]').click();
  await w.locator('.fi[data-n=fstab]').dblclick();
  const n = fenetre(page, 'fstab – Bloc-notes');
  await expect(n.locator('.fstat')).toContainText('Lecture seule');
  await expect(n.locator('textarea')).toHaveValue(/UUID/);
  await expect(n.locator('textarea')).toHaveAttribute('readonly', '');
  await n.locator('textarea').press('Control+s');
  await expect(n.locator('.dlg')).toContainText('Enregistrer une copie');
  expect(erreurs).toEqual([]);
});

test('Fichiers : un dossier réservé à l’administrateur le dit, un programme ne s’ouvre pas en texte', async ({ page }) => {
  const erreurs = await demarrer(page);
  await page.evaluate(async () => { (await import('/src/wm/wm.ts' as string)).openApp('files', ['systeme:']); });
  const w = page.locator('.win').filter({ has: page.locator('.fx') });
  await w.locator('.fi[data-n=root]').dblclick();
  await expect(w.locator('.empty')).toHaveText('Ce dossier est réservé à l’administrateur.');
  await page.evaluate(async () => { await (await import('/src/apps/openFile.ts' as string)).openFile(['systeme:', 'usr', 'bin', 'bash']); });
  await expect(page.locator('#toasts')).toContainText('Ce n’est pas un texte');
  expect(erreurs).toEqual([]);
});
