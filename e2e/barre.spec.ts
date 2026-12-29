import { expect, test, type Page } from '@playwright/test';
import { demarrer, fenetre } from './aide';

const reglages = async (page: Page) => {
  await page.evaluate(async () => { const { openApp } = await import('/src/wm/wm.ts'); openApp('settings', 'apparence#Barre des tâches'); });
  return fenetre(page, 'Paramètres');
};
const boite = async (page: Page, s: string) => (await page.locator(s).boundingBox())!;

for (const [place, attendu, bureau] of [
  ['haut', { x: 0, y: 0, width: 1280, height: 48 }, { x: 0, y: 48, width: 1280, height: 752 }],
  ['gauche', { x: 0, y: 0, width: 48, height: 800 }, { x: 48, y: 0, width: 1232, height: 800 }],
  ['droite', { x: 1232, y: 0, width: 48, height: 800 }, { x: 0, y: 0, width: 1232, height: 800 }],
] as const) test(`barre des tâches à la position « ${place} » : fenêtres et panneaux suivent`, async ({ page }) => {
  const erreurs = await demarrer(page), p = await reglages(page);
  await p.locator('.b-max').click();
  await p.locator(`[data-bplace="${place}"]`).click();
  expect(await boite(page, '#bar')).toEqual(attendu);
  expect(await boite(page, '#desk')).toEqual(bureau);
  // Fenêtre agrandie : toute la place qui reste, jamais sous la barre.
  await expect.poll(() => p.boundingBox()).toEqual(bureau);
  for (const [b, panneau] of [['#start', '#menu'], ['#trayL', '#quick'], ['#clk', '#cal'], ['#wdgb', '#wdg']]) {
    await page.locator(b).click();
    await expect(page.locator(panneau)).toBeVisible();
    await expect.poll(async () => { const r = await boite(page, panneau); return r.x >= bureau.x && r.y >= bureau.y && r.x + r.width <= bureau.x + bureau.width && r.y + r.height <= bureau.y + bureau.height; }).toBe(true);
    await page.keyboard.press('Escape');
  }
  // Le réglage est gardé.
  await page.reload();
  await expect(page.locator('body')).toHaveAttribute('data-barre', place);
  expect(erreurs).toEqual([]);
});

test('barre verticale : « Autres applis » et boutons déplacés à la souris', async ({ page }) => {
  await demarrer(page);
  const p = await reglages(page);
  await p.locator('[data-bplace="gauche"]').click();
  const cles = () => page.locator('#apps [data-app]').evaluateAll(l => l.map(e => (e as HTMLElement).dataset.app));
  const avant = await cles(), a = await boite(page, '#apps [data-app]:nth-child(1)'), c = await boite(page, '#apps [data-app]:nth-child(3)');
  await page.mouse.move(a.x + 20, a.y + 20); await page.mouse.down();
  await page.mouse.move(a.x + 20, c.y + 22, { steps: 6 }); await page.mouse.up();
  await expect.poll(cles).toEqual([avant[1], avant[2], avant[0], ...avant.slice(3)]);
  await page.setViewportSize({ width: 1280, height: 560 });
  const plus = page.locator('#plus');
  await expect(plus).toBeVisible();
  const [q, t] = [(await plus.boundingBox())!, (await page.locator('.tray').boundingBox())!];
  expect(q.y + q.height).toBeLessThanOrEqual(t.y + 1);
  await plus.click();
  await expect.poll(async () => (await boite(page, '#ctx')).x).toBeGreaterThanOrEqual(48);
});

test('taille de la barre : boutons, icônes et bureau suivent', async ({ page }) => {
  await demarrer(page);
  const p = await reglages(page);
  for (const [t, h, i] of [['grande', 60, 36], ['petite', 40, 22], ['normale', 48, 26]] as const) {
    await p.locator(`[data-btaille="${t}"]`).click();
    expect((await boite(page, '#bar')).height).toBe(h);
    expect((await boite(page, '#desk')).height).toBe(800 - h);
    await expect.poll(async () => (await boite(page, '#apps .ico >> nth=0')).width).toBe(i);
  }
});

test('barre masquée : elle revient au bord de l’écran, avec un panneau, et repart', async ({ page }) => {
  const erreurs = await demarrer(page), p = await reglages(page), bar = page.locator('#bar');
  await p.locator('[data-tg="barreAuto"]').click();
  expect((await boite(page, '#desk')).height).toBe(800);
  await page.mouse.move(600, 300);
  await expect(bar).toHaveClass(/cache/, { timeout: 4000 });
  await expect(bar).not.toBeInViewport();
  await page.mouse.move(600, 799);
  await expect(bar).not.toHaveClass(/cache/);
  await expect.poll(async () => (await boite(page, '#bar')).y).toBe(752);
  // Tant que la souris est dessus, elle reste.
  await page.mouse.move(600, 770); await page.waitForTimeout(900);
  await expect(bar).not.toHaveClass(/cache/);
  await page.mouse.move(600, 300);
  await expect(bar).toHaveClass(/cache/);
  // Menu Démarrer au clavier : la barre l'accompagne, et repart avec lui.
  await page.evaluate(async () => { const { togglePanel } = await import('/src/shell/panels.ts'); togglePanel('menu'); });
  await expect(bar).not.toHaveClass(/cache/);
  await page.waitForTimeout(900);
  await expect(bar).not.toHaveClass(/cache/);
  await page.keyboard.press('Escape');
  await expect(bar).toHaveClass(/cache/);
  // Bouton tenu (fenêtre déplacée, texte choisi) : elle ne gêne pas.
  await page.mouse.down(); await page.mouse.move(600, 799); await page.waitForTimeout(300);
  await expect(bar).toHaveClass(/cache/);
  await page.mouse.up();
  await p.locator('[data-tg="barreAuto"]').click();
  await expect(bar).not.toHaveClass(/cache/);
  expect((await boite(page, '#desk')).height).toBe(752);
  expect(erreurs).toEqual([]);
});
