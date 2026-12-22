import { expect, test } from '@playwright/test';
import { demarrer, fenetre, ouvrir } from './aide';

test('sécurité (démo) : analyse, quarantaine, restauration, protections', async ({ page }) => {
  const erreurs = await demarrer(page);
  await ouvrir(page, 'virus');
  const w = fenetre(page, 'Sécurité');
  await expect(w.locator('.note')).toContainText('Démo');
  await expect(w.locator('header')).toContainText('1 point à corriger');

  // Correctifs automatiques : activés depuis la liste, puis coupés par l'interrupteur.
  await w.locator('[data-act=fix][data-v=auto]').click();
  await expect(w.locator('header')).toContainText('est protégé');
  await w.locator('[data-act=auto]').click();
  await expect(w.locator('header')).toContainText('1 point à corriger');
  await w.locator('[data-act=auto]').click();
  await expect(w.locator('header')).toContainText('est protégé');

  await w.locator('[data-act=quick]').click();
  await expect(w.locator('progress')).toBeVisible();
  await expect(w.locator('header')).toContainText('1 menace à traiter');
  await expect(w.locator('.scan')).toContainText('terminée');
  await expect(w.locator('.scan .found')).toContainText('facture.pdf.exe');
  await w.locator('[data-act=isolate]').click();
  await expect(w.locator('.scan .found')).toContainText('en quarantaine');
  await expect(w.locator('header')).toContainText('est protégé');

  // Rien ne quitte la quarantaine sans confirmation.
  await w.locator('[data-act=purge]').click();
  await expect(w.locator('.dlg')).toContainText('définitivement');
  await w.locator('.dlg button:not(.pri)').click();
  await expect(w.locator('[data-act=purge]')).toHaveCount(1);
  await w.locator('[data-act=restore]').click();
  await expect(w.locator('.dlg')).toContainText('dangereux');
  await w.locator('.dlg .pri').click();
  await expect(w.locator('[data-act=purge]')).toHaveCount(0);

  // Arrêt d'une analyse.
  await w.locator('[data-act=full]').click();
  await w.locator('[data-act=stop]').click();
  await expect(w.locator('.scan')).toContainText('Analyse arrêtée');
  expect(erreurs).toEqual([]);
});

test('sécurité : accès depuis les Paramètres, réglages gardés', async ({ page }) => {
  await demarrer(page);
  await ouvrir(page, 'Paramètres');
  await fenetre(page, 'Paramètres').locator('.snav input').fill('antivirus');
  await fenetre(page, 'Paramètres').locator('[data-secu]').first().click();
  const w = fenetre(page, 'Sécurité');
  await w.locator('[data-every]').selectOption('day');
  await w.locator('[data-act=watch]').click();
  await expect(w.locator('[data-act=watch]')).toHaveAttribute('aria-pressed', 'false');
  await expect(w.locator('header')).toContainText('2 points à corriger');
  expect(await page.evaluate(() => { const s = JSON.parse(localStorage.getItem('lumen.set') ?? localStorage.getItem('set') ?? '{}'); return [s.avEvery, s.avWatch]; })).toEqual(['day', false]);
});
