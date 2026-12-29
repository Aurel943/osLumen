import { expect, test } from '@playwright/test';
import { demarrer, fenetre, ouvrir } from './aide';

/** Module de la page (serveur de développement) : même instance que l'interface. */
const preparer = (page: import('@playwright/test').Page) => page.evaluate(async () => {
  const f = (await import('/src/fs/index.ts' as string)).fs();
  for (const d of ['A', 'B']) await f.mkdir(['Documents', d]);
  await f.writeText(['Documents', 'A', 'x.txt'], 'nouveau'); await f.writeText(['Documents', 'B', 'x.txt'], 'ancien');
});

test('nom déjà pris : la question au clavier, remplacer puis annuler', async ({ page }) => {
  const erreurs = await demarrer(page);
  await preparer(page);
  await ouvrir(page, 'Fichiers');
  const w = fenetre(page, 'Fichiers');
  await w.locator('.fi[data-n="A"]').dblclick();
  await w.locator('.fi[data-n="x.txt"]').click();
  await page.keyboard.press('Control+x');
  await w.locator('.fnav [data-a="up"]').click();
  await w.locator('.fi[data-n="B"]').dblclick();
  await expect(w.locator('.crumb')).toContainText('B');
  await expect(w.locator('.fi[data-n="x.txt"]')).toBeVisible();
  await page.keyboard.press('Control+v');
  const q = page.locator('.cft');
  await expect(q.locator('p')).toHaveText('« x.txt » existe déjà dans « B ».');
  await expect(q.locator('.pri')).toBeFocused();
  // Échap : rien ne bouge, et on peut recoller.
  await page.keyboard.press('Escape');
  await expect(q).toHaveCount(0);
  await expect(w.locator('.fstat')).toContainText('coupé');
  await w.locator('.fgrid').focus();
  await page.keyboard.press('Control+v');
  await q.locator('[data-r="remplacer"]').click();
  await expect(w.locator('.fi')).toHaveCount(1);
  const lire = (d: string) => page.evaluate(async x => (await import('/src/fs/index.ts' as string)).fs().readText(['Documents', x, 'x.txt']).catch(() => null), d);
  await expect.poll(() => lire('B')).toBe('nouveau');
  await w.locator('[data-a="undo"]').click();
  await expect.poll(() => lire('B')).toBe('ancien');
  expect(await lire('A')).toBe('nouveau');
  expect(erreurs).toEqual([]);
});

test('longue copie : la carte montre l’avancement et s’arrête sur Annuler', async ({ page }) => {
  const erreurs = await demarrer(page);
  await preparer(page);
  await page.evaluate(async () => {
    const f = (await import('/src/fs/index.ts' as string)).fs();
    f.copy = (_p: unknown, _d: unknown, o: { signal: AbortSignal; avance: (a: object) => void }) => new Promise((_, ko) => { o.avance({ octets: 5e6, fichiers: 12 }); o.signal.addEventListener('abort', () => ko(Object.assign(new Error('x'), {})), { once: true }); });
    void (await import('/src/apps/files/echange.ts' as string)).put([['Documents', 'A']], ['Images'], false);
  });
  const c = page.locator('.copie');
  await expect(c.locator('b')).toHaveText('Copie de « A » vers « Images »');
  await expect(c.locator('small')).not.toBeEmpty();
  await c.getByRole('button', { name: 'Annuler' }).click();
  await expect(c).toHaveCount(0);
  expect(erreurs).toEqual([]);
});

test('favoris : épingler, ouvrir, ranger, retirer, retrouvés après rechargement', async ({ page }) => {
  const erreurs = await demarrer(page);
  await preparer(page);
  await ouvrir(page, 'Fichiers');
  const w = fenetre(page, 'Fichiers'), f = w.locator('.fav');
  // Par le menu, puis en déposant le dossier dans la colonne.
  await w.locator('.fi[data-n="A"]').click({ button: 'right' });
  await page.getByRole('menuitem', { name: 'Épingler dans les favoris' }).click();
  await expect(f).toHaveText(['A']);
  const b = (await w.locator('.fi[data-n="B"]').boundingBox())!;
  await page.mouse.move(b.x + 30, b.y + 20); await page.mouse.down(); await page.mouse.move(b.x + 10, b.y + 30, { steps: 4 });
  const z = w.locator('.favx');
  await expect(z).toBeVisible();
  const zb = (await z.boundingBox())!;
  await page.mouse.move(zb.x + 30, zb.y + 10, { steps: 6 }); await page.mouse.up();
  await expect(f).toHaveText(['A', 'B']);
  await expect(z).toBeHidden();
  // Ranger à la souris
  await f.nth(1).dragTo(f.nth(0), { targetPosition: { x: 20, y: 3 } });
  await expect(f).toHaveText(['B', 'A']);
  await f.nth(0).click();
  await expect(w.locator('.crumb')).toContainText('B');
  await expect(f.nth(0)).toHaveClass(/on/);
  await page.reload();
  await expect.poll(() => page.evaluate(() => document.querySelectorAll('#icons .di').length)).toBeGreaterThan(0);
  await page.locator('#lock').click();
  await expect(f).toHaveText(['B', 'A']);
  await f.nth(0).click({ button: 'right' });
  await page.getByRole('menuitem', { name: 'Retirer des favoris' }).click();
  await expect(f).toHaveText(['A']);
  expect(erreurs).toEqual([]);
});
