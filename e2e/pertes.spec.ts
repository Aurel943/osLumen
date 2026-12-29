import { expect, test } from '@playwright/test';
import { demarrer, fenetre } from './aide';

/** Ce qui pourrait faire perdre un travail : fichiers mal lus, gestes pendant un enregistrement. */

test('Bloc-notes : un fichier illisible n’est jamais vidé par Enregistrer', async ({ page }) => {
  const erreurs = await demarrer(page);
  await page.evaluate(async () => {
    const f = (await import('/src/fs/index.ts' as string)).fs(), lire = f.readText.bind(f);
    await f.writeText(['Documents', 'précieux.txt'], 'à garder');
    f.readText = async (p: string[]) => { if (p.at(-1) === 'précieux.txt') throw new Error('disque débranché'); return lire(p); };
    (await import('/src/wm/wm.ts' as string)).openApp('notes', ['Documents', 'précieux.txt']);
  });
  const w = fenetre(page, 'Bloc-notes');
  await expect(w.locator('.tt')).toContainText('Sans titre');
  await w.locator('textarea').press('Control+s');
  // Un nom est demandé au lieu d'écrire une page vide par-dessus.
  await expect(w.locator('.dlg')).toBeVisible();
  expect(await page.evaluate(async () => new TextDecoder().decode(await (await import('/src/fs/index.ts' as string)).fs().readBytes(['Documents', 'précieux.txt'])))).toBe('à garder');
  expect(erreurs).toEqual([]);
});

test('Bloc-notes : enregistrer pendant la lecture ne touche pas au fichier', async ({ page }) => {
  const erreurs = await demarrer(page);
  await page.evaluate(async () => {
    const f = (await import('/src/fs/index.ts' as string)).fs(), lire = f.readText.bind(f);
    await f.writeText(['Documents', 'lent.txt'], 'à garder');
    f.readText = async (p: string[]) => { if (p.at(-1) === 'lent.txt') await new Promise(ok => { (window as unknown as { suite: unknown }).suite = ok; }); return lire(p); };
    (await import('/src/wm/wm.ts' as string)).openApp('notes', ['Documents', 'lent.txt']);
  });
  const w = fenetre(page, 'lent.txt'), octets = () => page.evaluate(async () => new TextDecoder().decode(await (await import('/src/fs/index.ts' as string)).fs().readBytes(['Documents', 'lent.txt'])));
  await w.locator('textarea').press('Control+s');
  await page.waitForTimeout(300);
  expect(await octets()).toBe('à garder');
  await page.evaluate(() => (window as unknown as { suite: () => void }).suite());
  await expect(w.locator('textarea')).toHaveValue('à garder');
  await w.locator('textarea').fill('à garder, et la suite');
  await w.locator('textarea').press('Control+s');
  await expect.poll(octets).toBe('à garder, et la suite');
  expect(erreurs).toEqual([]);
});

test('Dessin : Ctrl + Z pendant un trait ne perd pas d’étape, un trait ajouté pendant l’enregistrement reste à enregistrer', async ({ page }) => {
  const erreurs = await demarrer(page);
  await page.evaluate(async () => { (await import('/src/wm/wm.ts' as string)).openApp('paint'); });
  const w = fenetre(page, 'Dessin'), b = (await w.locator('canvas').boundingBox())!, trait = async (y: number) => { await page.mouse.move(b.x + 30, b.y + y); await page.mouse.down(); await page.mouse.move(b.x + 120, b.y + y, { steps: 4 }); };
  const undo = w.locator('[data-a="undo"]');
  await trait(30); await page.mouse.up();
  await trait(60); await page.keyboard.press('Control+z'); await page.mouse.up();
  await undo.click(); await expect(undo).toBeEnabled();
  await undo.click(); await expect(undo).toBeDisabled();
  await trait(30); await page.mouse.up();
  await page.evaluate(async () => {
    const f = (await import('/src/fs/index.ts' as string)).fs(), ecrire = f.writeImage.bind(f);
    f.writeImage = async (p: string[], u: string) => { await new Promise(ok => { (window as unknown as { suite: unknown }).suite = ok; }); return ecrire(p, u); };
  });
  await w.locator('[data-a="save"]').click();
  await w.locator('.dlg .pri').click();
  await page.waitForFunction(() => 'suite' in window);
  await trait(90); await page.mouse.up();
  await page.evaluate(() => (window as unknown as { suite: () => void }).suite());
  await expect(page.locator('.toast', { hasText: 'Dessin enregistré' })).toBeVisible();
  await expect(w.locator('.tt')).toContainText('•');
  expect(erreurs).toEqual([]);
});

test('Moniteur : les mesures ne font perdre ni le clavier, ni un clic commencé', async ({ page }) => {
  const erreurs = await demarrer(page);
  await page.evaluate(async () => { const m = await import('/src/wm/wm.ts' as string); m.openApp('calc'); m.openApp('monitor'); });
  const w = fenetre(page, 'Moniteur système'), b = w.locator('[data-end]').first();
  const mesure = () => page.evaluate(async () => { const { emit } = await import('/src/core/bus.ts' as string), { lastInfo } = await import('/src/system/live.ts' as string); emit('sys', lastInfo()); });
  await expect(b).toBeVisible();
  await expect.poll(() => page.evaluate(async () => !!(await import('/src/system/live.ts' as string)).lastInfo())).toBe(true);
  await b.focus(); await mesure();
  await expect(b).toBeFocused();
  await b.hover(); await page.mouse.down(); await mesure(); await page.mouse.up();
  await expect(fenetre(page, 'Calculatrice')).toHaveCount(0);
  expect(erreurs).toEqual([]);
});

test('Propriétés : Échap ferme la boîte même quand le clavier est ailleurs', async ({ page }) => {
  const erreurs = await demarrer(page);
  await page.evaluate(async () => {
    const w = (await import('/src/wm/wm.ts' as string)).openApp('files', ['Documents']);
    await (await import('/src/apps/proprietes.ts' as string)).proprietes(w.el, [['Documents']]);
    (document.activeElement as HTMLElement).blur();
  });
  await expect(page.locator('.prop')).toBeVisible();
  await page.keyboard.press('Escape');
  await expect(page.locator('.prop')).toHaveCount(0);
  expect(erreurs).toEqual([]);
});
