import { expect, test, type Page } from '@playwright/test';
import { demarrer, pret } from './aide';

const ouvrirApplis = (page: Page, l: string[]) => page.evaluate(async l => { const { openApp } = await import('/src/wm/wm.ts'); l.forEach(a => openApp(a)); }, l);

test('barre des tâches pleine : l’appli active reste visible, les autres sont dans « Autres applis »', async ({ page }) => {
  await page.setViewportSize({ width: 1024, height: 600 });
  const erreurs = await demarrer(page), plus = page.locator('#plus');
  await expect(plus).toBeHidden();
  await ouvrirApplis(page, ['photos', 'telephone', 'camera', 'dicta', 'trash', 'monitor', 'security', 'calendar']);
  await expect(plus).toBeVisible();
  const actif = page.locator('#apps [data-app=calendar]');
  await expect(actif).toBeVisible();
  // Rien ne dépasse sur la zone de notification, et rien n'est coupé.
  const [p, t] = [(await plus.boundingBox())!, (await page.locator('.tray').boundingBox())!];
  expect(p.x + p.width).toBeLessThanOrEqual(t.x);
  await expect(page.locator('#apps [data-app=security]')).toBeHidden();
  await plus.click();
  const ligne = page.locator('#ctx button', { hasText: 'Sécurité' });
  await expect(ligne.locator('.ico')).toBeVisible();
  const m = (await page.locator('#ctx').boundingBox())!;
  expect(m.y + m.height).toBeLessThanOrEqual((await page.locator('#bar').boundingBox())!.y);
  await ligne.click();
  await expect(page.locator('#apps [data-app=security]')).toBeVisible();
  await expect(page.locator('.win.act .tt')).toHaveText('Sécurité');
  // Écran agrandi : tout revient.
  await page.setViewportSize({ width: 1600, height: 900 });
  await expect(plus).toBeHidden();
  await expect(actif).toBeVisible();
  expect(erreurs).toEqual([]);
});

test('notifications : bienvenue une seule fois, menu Démarrer jamais couvert', async ({ page }) => {
  await demarrer(page);
  const mot = page.locator('.toast', { hasText: 'Bienvenue sur Lumen OS' });
  await expect(mot).toBeVisible();
  await page.locator('#start').click();
  for (const width of [1280, 1024, 900]) {
    await page.setViewportSize({ width, height: 700 });
    const b = (await page.locator('#pw').boundingBox())!;
    expect(await page.evaluate(([x, y]) => !!document.elementFromPoint(x, y)?.closest('#pw'), [b.x + b.width / 2, b.y + b.height / 2])).toBe(true);
  }
  await page.reload(); await pret(page); await page.locator('#lock').click();
  await page.waitForTimeout(1200);
  await expect(mot).toHaveCount(0);
});

test('textes sur la couleur choisie : lisibles pour chaque couleur', async ({ page }) => {
  await demarrer(page);
  await ouvrirApplis(page, ['settings', 'clock']);
  const l = page.locator('.acc [data-ac]');
  for (let i = 0; i < await l.count(); i++) {
    await l.nth(i).evaluate(b => (b as HTMLElement).click());
    const c = await page.locator('.win .pri').first().evaluate(e => {
      const L = (s: string) => { const v = s.match(/[\d.]+/g)!.slice(0, 3).map(x => +x / 255).map(x => x <= .04045 ? x / 12.92 : ((x + .055) / 1.055) ** 2.4); return .2126 * v[0] + .7152 * v[1] + .0722 * v[2]; };
      const s = getComputedStyle(e), [a, b] = [L(s.color), L(s.backgroundColor)].sort((x, y) => y - x); return (a + .05) / (b + .05);
    });
    expect(c).toBeGreaterThanOrEqual(3);
  }
});

test('bouton principal : garde sa couleur au survol', async ({ page }) => {
  await demarrer(page);
  await page.mouse.move(2, 2);
  for (const a of ['shot', 'store', 'security', 'passwords', 'clock']) {
    await ouvrirApplis(page, [a]);
    const b = page.locator('.win.act .pri').first(), fond = () => b.evaluate(e => getComputedStyle(e).backgroundColor);
    await expect(b).toBeVisible();
    await b.hover();
    await expect.poll(fond).toBe('rgb(255, 122, 89)');
  }
});
