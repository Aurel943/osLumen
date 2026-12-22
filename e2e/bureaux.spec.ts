import { expect, test } from '@playwright/test';
import { demarrer, fenetre, ouvrir } from './aide';

test('bureaux virtuels : nouveau bureau, fenêtres séparées, déplacement par la vue des tâches', async ({ page }) => {
  const erreurs = await demarrer(page);
  await ouvrir(page, 'Calculatrice');
  const calc = fenetre(page, 'Calculatrice');
  await expect(calc).toBeVisible();

  // Vue des tâches, nouveau bureau, puis l'afficher : la Calculatrice n'y est pas.
  await page.locator('#tvb').click();
  await expect(page.locator('#tview')).toBeVisible();
  await page.locator('#tview [data-add]').click();
  await page.locator('#tview [data-go="1"]').click();
  await expect(page.locator('#tview')).toHaveCount(0);
  await expect(calc).toBeHidden();
  await expect(page.locator('#apps [data-app="calc"]')).not.toHaveClass(/run/);

  await ouvrir(page, 'Horloge');
  const horloge = fenetre(page, 'Horloge');
  await expect(horloge).toBeVisible();

  // Ctrl + Alt + Page préc. : retour au bureau 1.
  await page.keyboard.press('Control+Alt+PageUp');
  await expect(calc).toBeVisible();
  await expect(horloge).toBeHidden();

  // Glisser la Calculatrice sur le bureau 2.
  await page.keyboard.press('Control+Alt+Tab');
  await page.locator('#tview .tv-w', { hasText: 'Calculatrice' }).dragTo(page.locator('#tview .tv-d[data-d="1"]'));
  await page.keyboard.press('Escape');
  await expect(calc).toBeHidden();
  await page.keyboard.press('Control+Alt+PageDown');
  await expect(calc).toBeVisible();
  await expect(horloge).toBeVisible();
  expect(erreurs).toEqual([]);
});

test('presse-papiers : un texte copié se recolle depuis l’historique', async ({ page }) => {
  const erreurs = await demarrer(page);
  await ouvrir(page, 'Bloc-notes');
  const ta = fenetre(page, /Bloc-notes|Sans titre/).locator('textarea');
  await ta.fill('texte à garder');
  await ta.press('Control+a');
  await ta.press('Control+c');
  await ta.press('End');
  await ta.press('Enter');
  await page.keyboard.press('Control+Alt+v');
  await expect(page.locator('#clipp .cl-txt').first()).toHaveText('texte à garder');
  await page.locator('#clipp .cl-txt').first().click();
  await expect(ta).toHaveValue('texte à garder\ntexte à garder');
  expect(erreurs).toEqual([]);
});

test('accessibilité : contraste élevé', async ({ page }) => {
  await demarrer(page);
  await ouvrir(page, 'Paramètres');
  const w = fenetre(page, 'Paramètres');
  await w.locator('.snav [data-cat="acces"]').click();
  await w.locator('[data-tg="contrast"]').click();
  await expect(page.locator('body')).toHaveClass(/contrast/);
  await w.locator('[data-tg="contrast"]').click();
  await expect(page.locator('body')).not.toHaveClass(/contrast/);
});

test('paramètres : recherche dans toutes les catégories, horaires du mode nuit', async ({ page }) => {
  const erreurs = await demarrer(page);
  await ouvrir(page, 'Paramètres');
  const w = fenetre(page, 'Paramètres');
  await w.locator('.sq').fill('mode nuit auto');
  await expect(w.locator('.set .card:visible')).toHaveCount(1);
  await w.locator('[data-tg="nightAuto"]').click();
  await expect(page.locator('.set .card:visible')).toHaveCount(1);
  await w.locator('.snav [data-cat="ecran"]').click();
  await expect(w.locator('.sq')).toHaveValue('');
  // Une plage qui couvre maintenant l'active tout de suite
  await page.locator('[data-time="nightTo"]').fill('23:59');
  await page.locator('[data-time="nightFrom"]').fill('00:00');
  await expect(page.locator('#night')).toHaveClass(/on/);
  await w.locator('.sq').fill('introuvable xyz');
  await expect(w.locator('.rien')).toBeVisible();
  expect(erreurs).toEqual([]);
});

test('sauvegarde : créer puis restaurer un fichier supprimé', async ({ page }) => {
  const erreurs = await demarrer(page);
  await ouvrir(page, 'Paramètres');
  const p = fenetre(page, 'Paramètres');
  await p.locator('.snav [data-cat="donnees"]').click();
  await p.locator('[data-bk]').click();
  await expect(p.locator('[data-rs="files"]')).toBeVisible();
  await ouvrir(page, 'Fichiers');
  const f = fenetre(page, 'Fichiers');
  await f.locator('.fi[data-n="Bienvenue.txt"]').click();
  await f.locator('[data-a="del"]').click();
  await page.locator('.dlg .pri').click();
  await expect(f.locator('.fi[data-n="Bienvenue.txt"]')).toHaveCount(0);
  await p.locator('.tb').click();
  await p.locator('[data-rs="files"]').click();
  await expect(page.locator('.toast', { hasText: 'Restauration terminée' })).toContainText('1 fichier remis à sa place');
  await expect(f.locator('.fi[data-n="Bienvenue.txt"]')).toHaveCount(1);
  expect(erreurs).toEqual([]);
});
