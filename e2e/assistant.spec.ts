import { expect, test } from '@playwright/test';
import { demarrer, fenetre } from './aide';

test.beforeEach(async ({ page }) => { await page.clock.setFixedTime(new Date('2026-11-11T14:20:00+01:00')); });

test('assistant : réglage annulable, fichier retrouvé, rappel noté', async ({ page }) => {
  const erreurs = await demarrer(page);
  await page.evaluate(async () => {
    const m = '/src/fs/index.ts', f = (await import(m)).fs();
    await f.writeText(['Documents', 'Facture EDF mars.txt'], 'Total 84 euros'); await f.writeText(['Documents', 'Facture eau juin.txt'], 'Total 31 euros');
    const w = '/src/wm/wm.ts'; (await import(w)).openApp('assistant');
  });
  const w = fenetre(page, 'Assistant'), q = w.getByRole('textbox', { name: 'Votre demande' }), bulle = w.locator('.asst-b:not(.moi)').last();
  const dire = async (t: string) => { await q.fill(t); await q.press('Enter'); };
  await dire('Mets le mode nuit à 22 h');
  await expect(bulle).toContainText('chaque jour à 22 h');
  const reglage = () => page.evaluate(async () => { const m = '/src/settings/state.ts', { S } = await import(m); return [S.nightAuto, S.nightFrom]; });
  expect(await reglage()).toEqual([true, '22:00']);
  await bulle.getByRole('button', { name: 'Annuler' }).click();
  await expect(bulle.getByRole('button', { name: 'Annulé' })).toBeVisible();
  expect(await reglage()).toEqual([false, '21:00']);

  await dire('retrouve ma facture de mars');
  await expect(bulle.locator('.asst-r')).toHaveCount(1);
  await expect(bulle.locator('.asst-r')).toContainText('Facture EDF mars.txt');
  await dire('rappelle-moi d’appeler Léa demain à 18 h');
  await expect(bulle).toContainText('« Appeler Léa », demain à 18 h');
  await dire('qu’ai-je prévu demain ?');
  await expect(bulle).toContainText('18 h : Appeler Léa');
  await dire('raconte-moi une histoire');
  await expect(bulle).toContainText('Je ne sais pas faire ça');
  await dire('ouvre le premier');
  await expect(fenetre(page, 'Facture EDF mars.txt')).toBeVisible();
  expect(erreurs).toEqual([]);
});

test('menu Démarrer : une phrase comprise se fait avec Entrée', async ({ page }) => {
  const erreurs = await demarrer(page);
  await page.locator('#start').click();
  const q = page.locator('#q');
  // Un nom de réglage reste une recherche.
  await q.fill('mode nuit');
  await expect(page.locator('#res .row1').first()).toContainText('Mode nuit');
  await expect(page.locator('#res [data-phrase]')).toHaveCount(0);
  await q.fill('volume à 35 %');
  await expect(page.locator('#res .row1').first()).toContainText('Volume à 35 %');
  await q.press('Enter');
  await expect(page.locator('.toast').last()).toContainText('Volume à 35 %');
  expect(await page.evaluate(async () => { const m = '/src/settings/state.ts'; return (await import(m)).S.vol; })).toBe(35);
  await page.locator('#start').click();
  await q.fill('ouvre la calculatrice');
  await expect(page.locator('#res [data-phrase]')).toContainText('Ouvrir Calculatrice');
  await q.press('Enter');
  await expect(fenetre(page, 'Calculatrice')).toBeVisible();
  expect(erreurs).toEqual([]);
});
