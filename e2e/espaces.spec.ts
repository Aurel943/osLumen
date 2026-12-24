import { expect, test } from '@playwright/test';
import { demarrer, fenetre, ouvrir, pret } from './aide';

test('espaces : création, réglages propres, retour après un redémarrage, suppression annulée', async ({ page }) => {
  const erreurs = await demarrer(page);
  await ouvrir(page, 'Calculatrice');
  await expect(fenetre(page, 'Calculatrice')).toBeVisible();
  await expect(page.locator('#espb')).toBeHidden();
  const fond = () => page.locator('#desk').evaluate(e => (e as HTMLElement).style.backgroundImage);
  const commun = await fond();

  await page.locator('#tvb').click();
  await page.locator('#tview [data-esp]').click();
  const d = page.locator('.dlg .esp');
  await d.locator('[data-mo="Travail"]').click();
  await d.locator('[data-wa="3"]').click();
  await d.getByText('Ne pas déranger').click();
  await d.locator('.pri').click();
  await expect(page.locator('#espb')).toHaveText('Travail');
  await expect(fenetre(page, 'Calculatrice')).toBeHidden();
  expect(await fond()).not.toBe(commun);
  await ouvrir(page, 'Horloge');
  await expect(fenetre(page, 'Horloge')).toBeVisible();
  await page.waitForTimeout(400);

  // Redémarrage : même espace, même fenêtre.
  await page.reload(); await pret(page); await page.locator('#lock').click();
  await expect(page.locator('#espb')).toHaveText('Travail');
  await expect(fenetre(page, 'Horloge')).toBeVisible();
  await expect(fenetre(page, 'Calculatrice')).toBeHidden();

  // Un clic sur le bouton, puis sur l'autre bureau.
  await page.locator('#espb').click();
  await page.locator('#ctx button', { hasText: 'Bureau 1' }).click();
  await expect(fenetre(page, 'Calculatrice')).toBeVisible();
  await expect(fenetre(page, 'Horloge')).toBeHidden();
  expect(await fond()).toBe(commun);

  // Supprimé puis repris dans « Annuler ».
  await ouvrir(page, 'Paramètres');
  const p = fenetre(page, 'Paramètres');
  await p.locator('.snav [data-cat="espaces"]').click();
  await p.locator('[data-es="x"][data-i="1"]').click();
  await page.locator('.dlg .pri').click();
  await expect(page.locator('#espb')).toBeHidden();
  await expect(fenetre(page, 'Horloge')).toBeVisible();
  await page.keyboard.press('Control+Alt+u');
  const h = fenetre(page, 'Annuler');
  await h.locator('li', { hasText: 'Espace « Travail » supprimé' }).locator('button').click();
  await expect(fenetre(page, 'Horloge')).toBeHidden();
  await expect(p.locator('.card', { hasText: 'Travail' })).toContainText('1 fenêtre');
  expect(erreurs).toEqual([]);
});

test('annuler : fenêtre fermée, réglage, icône et événement reviennent chacun de leur côté', async ({ page }) => {
  const erreurs = await demarrer(page);
  await ouvrir(page, 'Paramètres');
  const p = fenetre(page, 'Paramètres');
  await p.locator('[data-th="dark"]').click();
  await expect(page.locator('body')).toHaveAttribute('data-mode', 'dark');
  await page.locator('#apps [data-app="calc"]').click({ button: 'right' });
  await page.locator('#ctx button', { hasText: 'Détacher' }).click();
  await expect(page.locator('#apps [data-app="calc"]')).toHaveCount(0);
  await p.locator('.tb button').last().click();
  await expect(p).toHaveCount(0);

  await page.keyboard.press('Control+Alt+u');
  const h = fenetre(page, 'Annuler');
  await expect(h.locator('li b')).toHaveText(['Fenêtre « Paramètres » fermée', '« Calculatrice » retiré de la barre des tâches', 'Mode de couleur : sombre']);
  await h.locator('li', { hasText: 'Mode de couleur' }).locator('button').click();
  await expect(page.locator('body')).toHaveAttribute('data-mode', 'light');
  await expect(h.locator('li.annule')).toHaveCount(1);
  await h.locator('li', { hasText: 'Calculatrice' }).locator('button').click();
  await expect(page.locator('#apps [data-app="calc"]')).toHaveCount(1);
  await h.locator('li', { hasText: 'Paramètres' }).locator('button').click();
  await expect(p).toBeVisible();
  expect(erreurs).toEqual([]);
});
