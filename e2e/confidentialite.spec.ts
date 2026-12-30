import { expect, test } from '@playwright/test';
import { demarrer, fenetre } from './aide';

test('confidentialité : couper une appli, filtrer et effacer le journal', async ({ page }) => {
  const erreurs = await demarrer(page);
  await page.evaluate(async () => { const m = '/src/wm/wm.ts'; (await import(m)).openApp('privacy'); });
  const w = fenetre(page, 'Confidentialité');
  await expect(w.locator('.note')).toContainText('imaginaires');
  const visio = w.locator('li', { hasText: 'Visio (exemple)' }).first(), net = visio.locator('[data-q=reseau]');
  await net.click();
  await expect(net).toHaveAttribute('aria-pressed', 'false');
  await expect(net).toHaveAttribute('title', 'Internet : coupé');
  // Le geste s'annule comme les autres.
  await page.evaluate(async () => { const m = '/src/core/historique.ts'; const x = await import(m); await x.defaire(x.dernier('reglage').id); });
  await expect(net).toHaveAttribute('aria-pressed', 'true');
  await w.locator('.seg button', { hasText: 'Caméra' }).click();
  await expect(w.locator('.pvj li')).toHaveCount(1);
  await w.locator('[data-cam]').click();
  await expect(w.locator('[data-cam]')).toHaveAttribute('aria-pressed', 'false');
  await w.locator('.seg button', { hasText: 'Tout' }).click();
  await w.locator('[data-eff]').click();
  await page.locator('.dlg button.pri').click();
  await expect(w.locator('.pvj')).toHaveCount(0);
  expect(erreurs).toEqual([]);
});

test('confidentialité : ouvrir une appli en fenêtre protégée, lui permettre un dossier, annuler', async ({ page }) => {
  const erreurs = await demarrer(page);
  await page.evaluate(async () => { const m = '/src/wm/wm.ts'; (await import(m)).openApp('privacy'); });
  const w = fenetre(page, 'Confidentialité'), choix = w.getByLabel('Protéger une appli');
  await choix.selectOption({ label: 'Jeu de cartes (exemple)' });
  await expect(page.locator('.dlg')).toContainText('repartira de zéro');
  // Rien n'est changé tant que la personne n'a pas confirmé.
  await page.locator('.dlg button.ghost').click();
  await expect(w.locator('.pvf')).toHaveCount(0);
  await choix.selectOption({ label: 'Jeu de cartes (exemple)' });
  await page.locator('.dlg button.pri').click();
  const l = w.locator('.pvf');
  await expect(l).toContainText('Ne voit que « Téléchargements');
  await l.locator('select').selectOption('Documents');
  await expect(l.locator('[data-ote=Documents]')).toBeVisible();
  await page.evaluate(async () => { const m = '/src/core/historique.ts'; const x = await import(m); await x.defaire(x.dernier('reglage').id); });
  await expect(l.locator('[data-ote]')).toHaveCount(0);
  await l.locator('[data-prot]').click();
  await expect(l).toHaveCount(0);
  await expect(choix).toBeVisible();
  expect(erreurs).toEqual([]);
});
