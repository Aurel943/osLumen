import { expect, test } from '@playwright/test';
import { demarrer, fenetre } from './aide';

/** Ce qui pourrait faire perdre un travail : fichiers mal lus, gestes pendant un enregistrement. */

test('Bloc-notes : un fichier illisible n’est jamais vidé par Enregistrer', async ({ page }) => {
  const erreurs = await demarrer(page);
  await page.evaluate(async () => {
    const f = (await import('/src/fs/index.ts' as string)).fs(), lire = f.readBytes.bind(f);
    await f.writeText(['Documents', 'précieux.txt'], 'à garder');
    f.readBytes = async (p: string[]) => { if (p.at(-1) === 'précieux.txt') throw new Error('disque débranché'); return lire(p); };
    (await import('/src/wm/wm.ts' as string)).openApp('notes', ['Documents', 'précieux.txt']);
  });
  const w = fenetre(page, 'Bloc-notes');
  await expect(w.locator('.tt')).toContainText('Sans titre');
  await w.locator('textarea').press('Control+s');
  // Un nom est demandé au lieu d'écrire une page vide par-dessus.
  await expect(w.locator('.dlg')).toBeVisible();
  expect(await page.evaluate(async () => (await import('/src/fs/index.ts' as string)).fs().readText(['Documents', 'précieux.txt']))).toBe('à garder');
  expect(erreurs).toEqual([]);
});

test('Bloc-notes : enregistrer pendant la lecture ne touche pas au fichier', async ({ page }) => {
  const erreurs = await demarrer(page);
  await page.evaluate(async () => {
    const f = (await import('/src/fs/index.ts' as string)).fs(), lire = f.readBytes.bind(f);
    await f.writeText(['Documents', 'lent.txt'], 'à garder');
    f.readBytes = async (p: string[]) => { if (p.at(-1) === 'lent.txt') await new Promise(ok => { (window as unknown as { suite: unknown }).suite = ok; }); return lire(p); };
    (await import('/src/wm/wm.ts' as string)).openApp('notes', ['Documents', 'lent.txt']);
  });
  const w = fenetre(page, 'lent.txt'), octets = () => page.evaluate(async () => (await import('/src/fs/index.ts' as string)).fs().readText(['Documents', 'lent.txt']));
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

test('Bloc-notes : un fichier Windows garde ses fins de ligne', async ({ page }) => {
  const erreurs = await demarrer(page);
  await page.evaluate(async () => {
    await (await import('/src/fs/index.ts' as string)).fs().writeText(['Documents', 'windows.txt'], 'un\r\ndeux\r\n');
    (await import('/src/wm/wm.ts' as string)).openApp('notes', ['Documents', 'windows.txt']);
  });
  const t = fenetre(page, 'windows.txt').locator('textarea');
  await expect(t).toHaveValue('un\ndeux\n');
  await t.press('Control+End'); await t.pressSequentially('trois'); await t.press('Control+s');
  await expect.poll(() => page.evaluate(async () => (await import('/src/fs/index.ts' as string)).fs().readText(['Documents', 'windows.txt']))).toBe('un\r\ndeux\r\ntrois');
  expect(erreurs).toEqual([]);
});

test('écran verrouillé : une question arrivée entre-temps attend derrière', async ({ page }) => {
  const erreurs = await demarrer(page);
  await page.evaluate(async () => {
    await (await import('/src/shell/session.ts' as string)).lock();
    (await import('/src/wm/dialog.ts' as string)).ask(document.body, 'Supprimer « a.txt » ?', null, () => { (window as unknown as { fait: boolean }).fait = true; });
  });
  const boite = page.locator('body>.dlg');
  expect(await boite.evaluate(e => (e as HTMLElement).inert && !e.contains(document.activeElement))).toBe(true);
  // Sans code, une touche déverrouille : elle ne répond pas à la question.
  await page.keyboard.press('Enter');
  await expect(page.locator('#lock')).toHaveClass(/up/);
  await expect(boite.locator('form')).toBeFocused();
  expect(await page.evaluate(() => 'fait' in window)).toBe(false);
  await boite.locator('.pri').click();
  expect(await page.evaluate(() => 'fait' in window)).toBe(true);
  expect(erreurs).toEqual([]);
});

test('Lecteur PDF : un document protégé demande son mot de passe', async ({ page }) => {
  const erreurs = await demarrer(page);
  // Une page vide, chiffrée avec le mot de passe « lumén 1 ».
  const pdf = 'JVBERi0xLjMKJeLjz9MKMSAwIG9iago8PAovUHJvZHVjZXIgPGQ3N2Y3NTIzM2Y+Cj4+CmVuZG9iagoyIDAgb2JqCjw8Ci9UeXBlIC9QYWdlcwovQ291bnQgMQovS2lkcyBbIDQgMCBSIF0KPj4KZW5kb2JqCjMgMCBvYmoKPDwKL1R5cGUgL0NhdGFsb2cKL1BhZ2VzIDIgMCBSCj4+CmVuZG9iago0IDAgb2JqCjw8Ci9UeXBlIC9QYWdlCi9SZXNvdXJjZXMgPDwKPj4KL01lZGlhQm94IFsgMC4wIDAuMCAyMDAgMTAwIF0KL1BhcmVudCAyIDAgUgo+PgplbmRvYmoKNSAwIG9iago8PAovViAyCi9SIDMKL0xlbmd0aCAxMjgKL1AgNDI5NDk2NzI5MgovRmlsdGVyIC9TdGFuZGFyZAovTyA8Yjk3NDgwNzU5NjMyMTNlMTdjZjYzNjEwYzBlOWVmMzUzYWU1YjYwOTY5MDhkN2RmNTlmZTYyNDNkZGVjNzk0ZD4KL1UgPGQ2OTMwMjllMzUwZTcwNzg2YTI0OWExYjBlYTU5OWJlMjhiZjRlNWU0ZTc1OGE0MTY0MDA0ZTU2ZmZmYTAxMDg+Cj4+CmVuZG9iagp4cmVmCjAgNgowMDAwMDAwMDAwIDY1NTM1IGYgCjAwMDAwMDAwMTUgMDAwMDAgbiAKMDAwMDAwMDA1OSAwMDAwMCBuIAowMDAwMDAwMTE4IDAwMDAwIG4gCjAwMDAwMDAxNjcgMDAwMDAgbiAKMDAwMDAwMDI2MSAwMDAwMCBuIAp0cmFpbGVyCjw8Ci9TaXplIDYKL1Jvb3QgMyAwIFIKL0luZm8gMSAwIFIKL0lEIFsgPDY0NjE2MTM2MzU2NjM3MzY2NjY1MzkzNzY0NjUzODM1MzI2MTMxMzA2NjY0MzMzMTMyMzE2NTYyMzYzNjMzMzM+IDw2NDYxNjEzNjM1NjYzNzM2NjY2NTM5Mzc2NDY1MzgzNTMyNjEzMTMwNjY2NDMzMzEzMjMxNjU2MjM2MzYzMzMzPiBdCi9FbmNyeXB0IDUgMCBSCj4+CnN0YXJ0eHJlZgo0NzYKJSVFT0YK';
  await page.evaluate(async b64 => {
    await (await import('/src/fs/index.ts' as string)).fs().writeBytes(['Documents', 'privé.pdf'], Uint8Array.from(atob(b64), c => c.charCodeAt(0)));
    (await import('/src/wm/wm.ts' as string)).openApp('pdf', ['Documents', 'privé.pdf']);
  }, pdf);
  const w = fenetre(page, 'Lecteur PDF'), champ = w.locator('.dlg input[type=password]');
  await expect(w.locator('.dlg p')).toContainText('protégé par un mot de passe');
  await champ.fill('faux'); await champ.press('Enter');
  await expect(w.locator('.dlg p')).toContainText('incorrect');
  await champ.fill('lumén 1'); await champ.press('Enter');
  await expect(w.locator('.pg')).toHaveText('Page 1 sur 1');
  // Renoncer laisse une phrase claire.
  await page.evaluate(async () => { (await import('/src/wm/wm.ts' as string)).openApp('pdf', ['Documents', 'privé.pdf']); });
  await page.locator('.dlg input[type=password]').press('Escape');
  await expect(page.locator('.pages .msg')).toContainText('il faut son mot de passe');
  expect(erreurs).toEqual([]);
});

test('réglages de départ : l’agenda et les alarmes restent', async ({ page }) => {
  await demarrer(page);
  const r = await page.evaluate(async () => {
    const { store } = await import('/src/core/store.ts' as string);
    store.set('events', [1]); store.set('recent', [2]); store.clear(['events']);
    return [store.get('events', null), store.get('recent', null)];
  });
  expect(r).toEqual([[1], null]);
});

test('Bloc-notes : Ctrl + 0 remet la taille du texte sur un clavier français', async ({ page }) => {
  await demarrer(page);
  await page.evaluate(async () => { (await import('/src/wm/wm.ts' as string)).openApp('notes'); });
  const w = fenetre(page, 'Bloc-notes'), t = w.locator('textarea'), taille = () => w.locator('.nx').evaluate(e => (e as HTMLElement).style.getPropertyValue('--nt'));
  await t.press('Control+=');
  expect(await taille()).toBe('16px');
  await t.dispatchEvent('keydown', { key: 'à', code: 'Digit0', ctrlKey: true, bubbles: true });
  expect(await taille()).toBe('15px');
});
