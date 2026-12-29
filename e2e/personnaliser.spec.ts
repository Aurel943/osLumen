import { expect, test, type Page } from '@playwright/test';
import { demarrer, fenetre, pret } from './aide';

const reglages = (page: Page, c: string) => page.evaluate(async c => { const { openApp } = await import('/src/wm/wm.ts'); openApp('settings', c); }, c);
const set = (page: Page) => page.evaluate(() => JSON.parse(localStorage.getItem('lumen.set') ?? '{}'));

test('raccourci changé, échangé, coupé, puis remis d’origine', async ({ page }) => {
  const erreurs = await demarrer(page);
  await reglages(page, 'region');
  const p = fenetre(page, 'Paramètres'), b = (id: string) => p.locator(`[data-rac-ch=${id}]`);
  // Pendant le choix, la touche ne déclenche rien ; une touche refusée est expliquée.
  await b('monitor').click();
  await page.keyboard.press('F3');
  await expect(p.locator('[role=status]', { hasText: 'réservés au système' })).toBeVisible();
  await page.keyboard.press('Control+Alt+x');
  await expect(b('monitor')).toHaveText('Ctrl + Alt + X');
  await expect(fenetre(page, 'Moniteur')).toHaveCount(0);
  await page.keyboard.press('Control+Alt+m');
  await expect(fenetre(page, 'Moniteur')).toHaveCount(0);
  await page.keyboard.press('Control+Alt+x');
  await expect(fenetre(page, 'Moniteur')).toBeVisible();
  // Touche déjà prise : échange après confirmation, et la bulle d'aide suit.
  await reglages(page, 'region');
  await b('widgets').click(); await page.keyboard.press('d');
  await p.locator('.dlg .pri').click();
  await expect(b('bureau')).toHaveText('Ctrl + Alt + G');
  await expect(page.locator('#showd')).toHaveAttribute('title', 'Afficher le bureau (Ctrl + Alt + G)');
  // Coupé, puis Échap ne change rien.
  await b('emojis').click(); await p.locator('[data-rac-non=emojis]').click();
  await expect(b('emojis')).toHaveText('Aucun');
  await page.keyboard.press('Control+Alt+j');
  await expect(page.locator('#emo')).toHaveCount(0);
  await b('term').click(); await page.keyboard.press('Escape');
  await expect(b('term')).toHaveText('Ctrl + Alt + T');
  expect((await set(page)).raccourcis).toEqual({ monitor: 'x', widgets: 'd', bureau: 'g', emojis: '' });
  await page.reload(); await pret(page); await page.locator('#lock').click();
  await expect(page.locator('#showd')).toHaveAttribute('title', 'Afficher le bureau (Ctrl + Alt + G)');
  await reglages(page, 'region');
  await p.locator('[data-rac-tout]').click();
  await expect(b('monitor')).toHaveText('Ctrl + Alt + M');
  expect((await set(page)).raccourcis).toEqual({});
  expect(erreurs).toEqual([]);
});

test('n’importe quelle couleur : essai, annulation, code, gardée et proposée ensuite', async ({ page }) => {
  const erreurs = await demarrer(page);
  await reglages(page, 'apparence');
  const p = fenetre(page, 'Paramètres'), ac = () => page.evaluate(() => document.body.style.getPropertyValue('--ac'));
  const avant = await ac();
  await p.locator('[data-autrec]').click();
  await p.locator('.nua [data-n=t]').fill('200');
  expect(await ac()).not.toBe(avant);
  await page.keyboard.press('Escape');
  await expect(p.locator('.nua')).toHaveCount(0);
  expect(await ac()).toBe(avant);
  await p.locator('[data-autrec]').click();
  await p.locator('.nua [data-code]').fill('#zz');
  await expect(p.locator('.nua .pri')).toBeDisabled();
  await p.locator('.nua [data-code]').fill('8E44AD');
  await p.locator('.nua .pri').click();
  expect(await ac()).toBe('#8e44ad');
  await expect(p.locator('[data-ac="#8e44ad"]')).toHaveClass('on');
  await p.locator('[data-ac]').first().click();
  await page.reload(); await pret(page); await page.locator('#lock').click();
  await reglages(page, 'apparence');
  await p.locator('[data-ac="#8e44ad"]').click();
  expect(await ac()).toBe('#8e44ad');
  // Blanc en mode clair : retouché pour que les bascules restent visibles.
  await p.locator('[data-th=light]').click();
  await p.locator('[data-autrec]').click();
  await p.locator('.nua [data-code]').fill('#ffffff');
  await expect(p.locator('.nua small')).toContainText('assombrit');
  await p.locator('.nua .pri').click();
  expect(await ac()).not.toBe('#ffffff');
  expect((await set(page)).accent).toBe('#ffffff');
  expect(erreurs).toEqual([]);
});

test('couleur libre pour un espace et dans l’accueil', async ({ page }) => {
  const erreurs = await demarrer(page);
  await page.evaluate(async () => { const { editer } = await import('/src/shell/espaces.ts'); void editer(0); });
  const f = page.locator('.dlg .esp');
  await f.locator('[name=nom]').fill('Perso');
  await f.locator('[data-autrec]').click();
  await page.locator('.nua [data-code]').fill('#123abc');
  await page.locator('.nua .pri').click();
  await expect(f.locator('[data-co="#123abc"]')).toHaveClass('on');
  await f.locator('.pri').click();
  await expect(page.locator('#espb i')).toHaveCSS('background-color', 'rgb(18, 58, 188)');
  await page.evaluate(async () => { const { openWelcome } = await import('/src/shell/welcome.ts'); openWelcome(); });
  await page.locator('#welcome [data-a=next]').click(); await page.locator('#welcome [data-a=next]').click();
  await page.locator('#welcome [data-a=autrec]').click();
  await page.locator('.nua [data-code]').fill('#0a7'); await page.keyboard.press('Enter');
  await expect(page.locator('#welcome [data-v="#00aa77"]')).toHaveClass('on');
  expect(erreurs).toEqual([]);
});

test('notifications gardées après un rechargement, et leur clic marche encore', async ({ page }) => {
  const erreurs = await demarrer(page);
  await page.evaluate(async () => { const t = await import('/src/shell/toast.ts'); t.oublierNotifs(); t.toast('Voir les mises à jour', 'Cliquez pour les voir.', null, ['settings', 'maj']); });
  await page.reload(); await pret(page); await page.locator('#lock').click();
  await page.locator('#clk').click();
  const n = page.locator('#nlist [data-n]', { hasText: 'Voir les mises à jour' });
  await n.click();
  await expect(fenetre(page, 'Paramètres').locator('section h2')).toHaveText('Mises à jour');
  await page.locator('#clk').click(); await page.locator('#nclr').click();
  await page.reload(); await pret(page); await page.locator('#lock').click(); await page.locator('#clk').click();
  await expect(n).toHaveCount(0);
  expect(erreurs).toEqual([]);
});

test('horaires de Ne pas déranger', async ({ page }) => {
  await page.clock.install({ time: new Date('2026-01-05T21:59:30+01:00') });
  await demarrer(page);
  await reglages(page, 'systeme');
  const p = fenetre(page, 'Paramètres');
  await p.locator('[data-tg=dndAuto]').click();
  await expect(p.locator('[data-time=dndFrom]')).toHaveValue('22:00');
  const calme = () => page.evaluate(async () => (await import('/src/settings/state.ts')).Q.dnd);
  expect(await calme()).toBe(false);
  await page.clock.runFor(60_000);
  expect(await calme()).toBe(true);
  await page.locator('[data-panel=quick]').click();
  await expect(page.locator('#tiles [data-k=dnd]')).toHaveAttribute('aria-pressed', 'true');
  await p.locator('[data-time=dndFrom]').fill('23:00');
  await expect.poll(calme).toBe(false);
});
