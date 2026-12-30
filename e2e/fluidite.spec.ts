import { expect, test, type Page } from '@playwright/test';
import { demarrer, ouvrir } from './aide';

/** Impose l'écart entre deux images : le résultat ne dépend plus de la vitesse de l'ordinateur d'essai. */
const cadence = (page: Page, ms: number) => page.addInitScript(ecart => {
  let t = 0;
  window.requestAnimationFrame = f => window.setTimeout(() => f(t += ecart), ecart);
  window.cancelAnimationFrame = n => clearTimeout(n);
}, ms);
/** Ouvre et ferme le menu Démarrer, dont l'apparition est animée. */
async function gestes(page: Page, n: number): Promise<void> {
  for (let i = 0; i < n; i++) { await page.locator('#start').click(); await page.waitForTimeout(350); }
}
const flouDe = (page: Page, sel: string) => page.locator(sel).evaluate(e => getComputedStyle(e).backdropFilter);
/** Flou en direct des petits éléments : les grands panneaux n'en ont plus en « Automatique ». */
const flou = (page: Page) => flouDe(page, '#snap');
const choisir = async (page: Page, fx: string) => { await page.locator(`[data-fx="${fx}"]`).click(); await expect(page.locator(`[data-fx="${fx}"]`)).toHaveClass(/on/); };

test('effets : flous retirés quand l’affichage saccade, animations gardées, choix respecté', async ({ page }) => {
  await cadence(page, 60);
  const erreurs = await demarrer(page), corps = page.locator('body');
  expect(await flou(page)).toContain('blur');
  await expect(async () => { await gestes(page, 4); await expect(corps).toHaveClass(/sansflou/, { timeout: 100 }); }).toPass({ timeout: 20_000 });
  expect(await flou(page)).toBe('none');
  await expect(corps).not.toHaveClass(/eco/);
  await page.keyboard.press('Escape');
  await ouvrir(page, 'Effets visuels');
  await expect(page.getByText('Flous retirés : l’affichage ralentissait.')).toBeVisible();
  const duree = await page.locator('.panel').first().evaluate(e => getComputedStyle(e).animationDuration);
  expect(parseFloat(duree)).toBeGreaterThan(0);
  // « Complets » : les flous reviennent et restent, même si l'affichage saccade encore.
  await choisir(page, 'full');
  expect(await flou(page)).toContain('blur');
  await gestes(page, 14);
  await expect(corps).not.toHaveClass(/sansflou/);
  await expect(corps).not.toHaveClass(/verre/);
  expect(await flouDe(page, '#menu')).toContain('blur');
  // « Allégés » : tout est coupé, comme avant.
  await choisir(page, 'light');
  await expect(corps).toHaveClass(/eco/);
  await expect(corps).not.toHaveClass(/sansflou/);
  expect(erreurs).toEqual([]);
});

test('effets : flous gardés quand l’affichage est fluide', async ({ page }) => {
  await cadence(page, 16);
  await demarrer(page);
  await gestes(page, 14);
  await expect(page.locator('body')).not.toHaveClass(/sansflou/);
  expect(await flou(page)).toContain('blur');
});

test('effets : les grands panneaux montrent le fond d’écran flouté d’avance, sans flou refait à chaque image', async ({ page }) => {
  const erreurs = await demarrer(page), corps = page.locator('body');
  await expect(corps).toHaveClass(/verre/);
  const verre = () => corps.evaluate(e => e.style.getPropertyValue('--verre'));
  const avant = await verre();
  expect(avant).toContain('data:image/png');
  await page.locator('#start').click();
  for (const p of ['#menu', '#bar']) expect(await flouDe(page, p)).toBe('none');
  expect(await page.locator('#menu').evaluate(e => getComputedStyle(e).backgroundImage)).toContain('data:image/png');
  await page.keyboard.press('Escape');
  // L'image suit le fond d'écran et la taille de l'écran.
  await ouvrir(page, 'Fond d’écran');
  await page.locator('[data-wl="3"]').click();
  await expect.poll(verre).not.toBe(avant);
  await expect(corps).toHaveClass(/verre/);
  const nuit = await verre();
  await page.setViewportSize({ width: 900, height: 900 });
  await expect.poll(verre).not.toBe(nuit);
  // Contraste élevé et « Allégés » : panneaux pleins, sans verre.
  await page.setViewportSize({ width: 1280, height: 800 });
  await ouvrir(page, 'Effets visuels');
  await choisir(page, 'light');
  await expect(corps).not.toHaveClass(/verre/);
  expect(erreurs).toEqual([]);
});
