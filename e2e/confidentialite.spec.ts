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
