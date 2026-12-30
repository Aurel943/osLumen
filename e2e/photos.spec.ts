import { expect, test, type Page } from '@playwright/test';
import { demarrer, fenetre } from './aide';

// Fausse caméra et faux micro de Chromium, sans demande d'autorisation.
test.use({ launchOptions: { args: ['--use-fake-device-for-media-stream', '--use-fake-ui-for-media-stream'] } });
const ouvrir = (page: Page, app: string) => page.evaluate(async a => { const { openApp } = await import('/src/wm/wm.ts'); openApp(a); }, app);

test('Photos : par mois, puis une copie recadrée', async ({ page }) => {
  const erreurs = await demarrer(page);
  await page.evaluate(async () => {
    const { fs } = await import('/src/fs/index.ts');
    const c = document.createElement('canvas'); c.width = 400; c.height = 200; const x = c.getContext('2d')!; x.fillStyle = '#c33'; x.fillRect(0, 0, 400, 200);
    await fs().mkdir(['Images', 'Vacances']);
    await fs().writeImage(['Images', 'Vacances', 'IMG_20240131_142530.png'], c.toDataURL());
    await fs().writeImage(['Images', 'IMG_20240201_080000.png'], c.toDataURL());
  });
  await ouvrir(page, 'photos');
  const p = fenetre(page, 'Photos');
  await expect(p.locator('h3', { hasText: 'Janvier 2024' })).toBeVisible();
  await expect(p.locator('h3', { hasText: 'Février 2024' })).toBeVisible();
  await p.locator('select').selectOption('Vacances');
  await expect(p.locator('[data-p]')).toHaveCount(1);
  await expect(p.locator('[data-p] img')).toBeVisible();
  await p.locator('[data-p]').click({ button: 'right' });
  await page.locator('#ctx button', { hasText: 'Recadrer' }).click();
  await p.locator('.rogne select').selectOption({ label: 'Carré' });
  await expect(p.locator('.rg-t')).toHaveText('200 × 200');
  const b = (await p.locator('[data-p="se"]').boundingBox())!;
  await page.mouse.move(b.x + 13, b.y + 13); await page.mouse.down(); await page.mouse.move(b.x - 40, b.y - 40, { steps: 4 }); await page.mouse.up();
  await expect(p.locator('.rg-t')).not.toHaveText('200 × 200');
  await p.locator('[data-r]').click();
  await expect(p.locator('.rg-t')).toHaveText('200 × 200');
  await p.locator('[data-ok]').click();
  await expect(fenetre(page, 'IMG_20240131_142530 - recadrée.png')).toBeVisible();
  await expect(p.locator('[data-p]')).toHaveCount(2);
  expect(erreurs).toEqual([]);
});

test('Caméra : photo et vidéo, éteinte quand la fenêtre est réduite', async ({ page }) => {
  const erreurs = await demarrer(page);
  await ouvrir(page, 'camera');
  const c = fenetre(page, 'Caméra');
  await expect(c.locator('[data-photo]')).toBeDisabled();
  await c.locator('[data-go]').click();
  await c.locator('[data-photo]').click();
  await expect(c.locator('[data-voir]')).toBeVisible();
  await c.locator('[data-film]').click();
  await expect(c.locator('.cam-t')).toHaveText('0:01');
  await c.locator('[data-film]').click();
  await expect(page.locator('.toast', { hasText: 'Vidéo enregistrée' })).toBeVisible();
  const l = await page.evaluate(async () => { const { fs } = await import('/src/fs/index.ts'); const d = await fs().details(['Images', 'Caméra']); return Object.entries(d).map(([n, x]) => [n.split('.').pop(), x.size > 1000]); });
  expect(l.sort()).toEqual([['jpg', true], ['webm', true]]);
  await expect(c.locator('[data-photo]')).toBeEnabled();
  await c.locator('.tb button').first().click();
  await expect.poll(() => page.evaluate(() => (document.querySelector('.cam video') as HTMLVideoElement).srcObject === null)).toBe(true);
  expect(erreurs).toEqual([]);
});

test('Dictaphone : enregistre, écoute, renomme', async ({ page }) => {
  const erreurs = await demarrer(page);
  await ouvrir(page, 'dicta');
  const d = fenetre(page, 'Dictaphone');
  await d.locator('.dic-r').click();
  await expect(d.locator('[role=timer]')).toHaveText('0:02');
  await d.locator('.dic-r').click();
  await expect(d.locator('.dic-e')).toHaveCount(1);
  await d.locator('[data-j]').click();
  await expect(d.locator('audio')).toBeVisible();
  await d.locator('.dic-e [data-r]').click();
  await d.locator('.dlg input').fill('Idée de cadeau');
  await page.keyboard.press('Enter');
  await expect(d.locator('.dic-e b')).toHaveText('Idée de cadeau');
  // Fermée pendant une prise : ce qui est enregistré est gardé.
  await d.locator('.dic-r').click();
  await expect(d.locator('[role=timer]')).toHaveText('0:01');
  await d.locator('.tb button').last().click();
  await d.locator('.dlg button').last().click();
  await expect(d).toHaveCount(0);
  await expect.poll(() => page.evaluate(async () => { const { fs } = await import('/src/fs/index.ts'); return (await fs().list(['Documents', 'Enregistrements vocaux'])).length; })).toBe(2);
  expect(erreurs).toEqual([]);
});

test('fenêtre fermée pendant l’ouverture du micro ou de la caméra : rien ne reste allumé', async ({ page }) => {
  const erreurs = await demarrer(page);
  // Appareils lents à répondre, comme au premier branchement.
  await page.evaluate(() => {
    const m = navigator.mediaDevices, vrai = m.getUserMedia.bind(m), flux: MediaStream[] = []; (window as unknown as { flux: MediaStream[] }).flux = flux;
    m.getUserMedia = async c => { const f = await vrai(c); flux.push(f); await new Promise(r => setTimeout(r, 400)); return f; };
  });
  const allumes = () => page.evaluate(() => { const l = (window as unknown as { flux: MediaStream[] }).flux; return [l.length, l.flatMap(f => f.getTracks()).filter(t => t.readyState === 'live').length]; });
  await ouvrir(page, 'dicta');
  const d = fenetre(page, 'Dictaphone');
  await d.locator('.dic-r').click(); await expect.poll(async () => (await allumes())[0]).toBe(1);
  await page.waitForTimeout(250); await d.locator('.tb button').last().click();
  await expect.poll(allumes).toEqual([1, 0]);
  await ouvrir(page, 'camera'); await fenetre(page, 'Caméra').locator('[data-go]').click();
  await expect.poll(async () => (await allumes())[0]).toBe(2);
  await page.waitForTimeout(250); await fenetre(page, 'Caméra').locator('.tb button').last().click();
  await expect.poll(allumes).toEqual([2, 0]);
  expect(erreurs).toEqual([]);
});

test('clavier à l’écran : écrit dans le champ choisi', async ({ page }) => {
  const erreurs = await demarrer(page);
  await ouvrir(page, 'notes');
  const t = fenetre(page, 'Bloc-notes').locator('textarea');
  await t.click();
  await page.keyboard.press('Control+Alt+k');
  const k = page.locator('#kbdx'), touche = (x: string) => k.locator(`[data-t="${x}"]`).click();
  await k.locator('[data-mod="maj"]').click();
  await touche('é'); await touche('t'); await touche('a'); await k.locator('[data-k="Backspace"]').click(); await touche('é');
  await k.locator('[data-e]').click(); await k.locator('[data-sym]').click(); await touche('€');
  await k.locator('[data-k="Enter"]').click();
  await expect(t).toHaveValue('Été €\n');
  await k.locator('[data-x]').click();
  await expect(k).toHaveCount(0);
  expect(erreurs).toEqual([]);
});
