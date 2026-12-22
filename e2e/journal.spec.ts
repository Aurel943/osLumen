import { expect, test } from '@playwright/test';
import { demarrer, fenetre, ouvrir } from './aide';

test('journal : une erreur non rattrapée apparaît dans le Moniteur système', async ({ page }) => {
  await demarrer(page);
  await page.evaluate(() => { setTimeout(() => { throw new Error('panne simulée'); }); });
  await ouvrir(page, 'Moniteur');
  const w = fenetre(page, 'Moniteur');
  await expect(w.locator('.tr.jl', { hasText: 'panne simulée' })).toBeVisible();
  await w.locator('[data-jclear]').click();
  await expect(w.locator('.tr.jl')).toHaveCount(0);
});
