import { expect, test } from '@playwright/test';
import { fenetre, ouvrir, pret } from './aide';

test('hors ligne : après une première visite, le site se recharge et les applis s’ouvrent sans réseau', async ({ page, context }) => {
  const erreurs: string[] = [];
  page.on('pageerror', e => erreurs.push(e.message));
  await page.goto('/');
  await page.evaluate(() => navigator.serviceWorker.ready);
  await expect.poll(() => page.evaluate(async () => {
    const k = (await caches.keys()).find(x => x.startsWith('lumen-') && x !== 'lumen-polices');
    return k ? (await (await caches.open(k)).keys()).length : 0;
  })).toBeGreaterThan(20);

  await context.setOffline(true);
  await page.reload();
  await pret(page);
  await expect(page.locator('#lock')).toBeVisible();
  await page.locator('#lock').click();
  await expect(page.locator('#lock')).toHaveClass(/up/);
  // Une appli chargée à la demande (Terminal) vient elle aussi du cache.
  await ouvrir(page, 'Terminal');
  await expect(fenetre(page, 'Terminal').locator('.bd')).toContainText('Lumen OS');
  // Le téléphone de démonstration s'ouvre aussi, et non Lumen OS dans son propre cadre.
  await page.evaluate(() => { const f = document.createElement('iframe'); f.id = 'essai'; f.src = 'telephone.html#demo'; document.body.append(f); });
  await expect(page.frameLocator('#essai').locator('#p')).toContainText('Photos et vidéos');
  expect(erreurs).toEqual([]);
});
