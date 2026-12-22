import { expect, test } from '@playwright/test';
import { demarrer, fenetre, ouvrir, pret } from './aide';

test('démarrage : écran de verrouillage, puis bureau et barre des tâches', async ({ page }) => {
  const erreurs = await demarrer(page);
  await expect(page.locator('#bar')).toBeVisible();
  await expect(page.locator('#icons .di').first()).toBeVisible();
  expect(erreurs).toEqual([]);
});

test('avec un code, rien derrière l’écran de verrouillage ne reçoit le clavier', async ({ page }) => {
  await page.goto('/');
  await page.evaluate(async () => { const m = await import('/src/shell/pin.ts'); await m.setPin('2468'); });
  await page.reload();
  await pret(page);
  await page.keyboard.press('Enter');
  await expect(page.locator('#lkP')).toBeFocused();
  for (let i = 0; i < 6; i++) await page.keyboard.press('Tab');
  // Le focus ne quitte pas l'écran de verrouillage (le bureau est « inert »).
  expect(await page.evaluate(() => !!document.activeElement?.closest('#lock') || document.activeElement === document.body)).toBe(true);
  await page.locator('#lkP').fill('0000');
  await page.locator('#lkP').press('Enter');
  await expect(page.locator('#lkE')).toHaveText('Code incorrect.');
  // Un clic à côté a pu faire quitter le champ : la frappe y va quand même, première touche comprise.
  await page.evaluate(() => (document.activeElement as HTMLElement).blur());
  await page.keyboard.type('2468');
  await expect(page.locator('#lkP')).toHaveValue('2468');
  await page.keyboard.press('Enter');
  await expect(page.locator('#lock')).toHaveClass(/up/);
  // Ctrl + Alt + L verrouille de nouveau.
  await page.keyboard.press('Control+Alt+l');
  await expect(page.locator('#lock')).not.toHaveClass(/up/);
});

test('fenêtres : ouvrir, réduire, rouvrir depuis la barre des tâches, agrandir, fermer', async ({ page }) => {
  const erreurs = await demarrer(page);
  await ouvrir(page, 'Calculatrice');
  const w = fenetre(page, 'Calculatrice');
  await expect(w).toBeVisible();
  await w.locator('.b-min').click();
  await expect(w).toHaveClass(/min/);
  await page.locator('#bar').getByRole('button', { name: /Calculatrice/ }).first().click();
  await expect(w).not.toHaveClass(/min/);
  await w.locator('.b-max').click();
  await expect(w).toHaveClass(/max/);
  await w.locator('.b-x').click();
  await expect(w).toHaveCount(0);
  expect(erreurs).toEqual([]);
});

test('calculatrice : enchaîne les opérations de gauche à droite', async ({ page }) => {
  await demarrer(page);
  await ouvrir(page, 'Calculatrice');
  const w = fenetre(page, 'Calculatrice');
  for (const k of ['2', '+', '3', '×', '4', '=']) await w.locator(`[data-k="${k}"]`).click();
  await expect(w.locator('.cdisp b')).toHaveText('20');
});

test('bloc-notes : le texte tapé est enregistré dans Documents', async ({ page }) => {
  const erreurs = await demarrer(page);
  await ouvrir(page, 'Bloc-notes');
  const w = fenetre(page, /Bloc-notes|Sans titre/);
  await expect(w).toBeVisible();
  await w.locator('textarea').fill('Bonjour depuis les tests');
  await w.locator('textarea').press('Control+s');
  // Premier enregistrement : le nom est demandé.
  await w.locator('.dlg input').fill('essai.txt');
  await w.locator('.dlg .pri').click();
  await expect(w.locator('.tt')).toHaveText(/essai\.txt/);
  const texte = await page.evaluate(async () => {
    const { fs } = await import('/src/fs/index.ts');
    return fs().readText([...fs().special.documents, 'essai.txt']);
  });
  expect(texte).toBe('Bonjour depuis les tests');
  expect(erreurs).toEqual([]);
});
