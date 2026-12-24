import { expect, test } from '@playwright/test';
import { demarrer, fenetre, ouvrir } from './aide';

/** Petite image rouge créée dans le navigateur, posée dans Images. */
const photo = (page: import('@playwright/test').Page, nom = 'photo.png') => page.evaluate(async n => {
  const c = document.createElement('canvas'); c.width = 320; c.height = 200; const x = c.getContext('2d')!; x.fillStyle = '#c00'; x.fillRect(0, 0, 320, 200);
  const { fs } = await import('/src/fs/index.ts'); await fs().writeImage(['Images', n], c.toDataURL('image/png'));
}, nom);

test('émojis : recherche en français et insertion dans le Bloc-notes', async ({ page }) => {
  const erreurs = await demarrer(page);
  await ouvrir(page, 'Bloc-notes');
  const t = fenetre(page, 'Bloc-notes').locator('textarea');
  await t.fill('Bravo '); await t.press('End');
  await page.keyboard.press('Control+Alt+j');
  await page.locator('#emo input').fill('fusée');
  await expect(page.locator('#emo .em-l button').first()).toHaveText('🚀');
  await page.keyboard.press('Enter');
  await expect(page.locator('#emo')).toHaveCount(0);
  await expect(t).toHaveValue('Bravo 🚀');
  await page.keyboard.press('Control+Alt+j');
  await expect(page.locator('#emo h4').first()).toHaveText('Récents');
  await page.keyboard.press('Escape');
  await expect(page.locator('#emo')).toHaveCount(0);
  expect(erreurs).toEqual([]);
});

test('sa propre photo en fond d’écran, gardée après un rechargement', async ({ page }) => {
  const erreurs = await demarrer(page);
  await photo(page);
  await ouvrir(page, 'Paramètres');
  const p = fenetre(page, 'Paramètres');
  await p.locator('[data-wp]').click();
  await p.locator('.plist [data-n="photo.png"]').click();
  await expect(page.locator('#desk')).toHaveCSS('background-image', /blob:/);
  await page.reload();
  await expect(page.locator('#desk')).toHaveCSS('background-image', /blob:/);
  expect(erreurs).toEqual([]);
});

test('photo de profil dans le menu Démarrer', async ({ page }) => {
  await demarrer(page);
  await photo(page);
  await page.evaluate(async () => { const { openApp } = await import('/src/wm/wm.ts'); openApp('settings', 'compte'); });
  const p = fenetre(page, 'Paramètres');
  await p.locator('[data-avp]').click();
  await p.locator('.plist [data-n="photo.png"]').click();
  await expect(page.locator('#avL')).toHaveClass(/photo/);
  await p.locator('[data-avx]').click();
  await expect(page.locator('#avL')).toHaveText('U');
});

test('propriétés d’un dossier et d’une image', async ({ page }) => {
  await demarrer(page);
  await photo(page);
  await page.evaluate(async () => { const { openApp } = await import('/src/wm/wm.ts'); openApp('files', ['Images']); });
  const f = fenetre(page, 'Images');
  await f.locator('.fi[data-n="photo.png"]').click();
  await page.keyboard.press('Alt+Enter');
  await expect(f.locator('.prop')).toContainText('320 × 200 pixels');
  await expect(f.locator('[data-k="Emplacement"]')).toHaveText('Images');
  await page.keyboard.press('Escape');
  await expect(f.locator('.prop')).toHaveCount(0);
  await f.locator('.fgrid').click({ button: 'right', position: { x: 300, y: 200 } });
  await page.locator('#ctx button', { hasText: 'Propriétés du dossier' }).click();
  await expect(f.locator('[data-k="Contient"]')).toContainText('fichier');
});

test('capture d’une zone choisie à la souris', async ({ page }) => {
  const erreurs = await demarrer(page);
  // Partage d'écran simulé : une image qui tient la place de l'écran.
  await page.evaluate(() => {
    const c = document.createElement('canvas'); c.width = innerWidth; c.height = innerHeight; const x = c.getContext('2d')!;
    const peindre = () => { x.fillStyle = '#2a9d8f'; x.fillRect(0, 0, c.width, c.height); }; peindre(); setInterval(peindre, 50);
    Object.defineProperty(navigator, 'mediaDevices', { value: { getDisplayMedia: async () => c.captureStream(20) }, configurable: true });
  });
  await page.keyboard.press('Control+Alt+s');
  await expect(page.locator('#decoupe')).toBeVisible();
  await page.mouse.move(100, 100); await page.mouse.down(); await page.mouse.move(300, 220, { steps: 4 }); await page.mouse.up();
  await expect(page.locator('#decoupe')).toHaveCount(0);
  await expect(page.locator('.toast', { hasText: 'Capture d’écran enregistrée' })).toBeVisible();
  const taille = await page.evaluate(async () => {
    const { fs } = await import('/src/fs/index.ts'), d = ['Images', 'Captures d’écran'], l = await fs().list(d);
    const i = new Image(); i.src = await fs().readImage([...d, l[0].name]); await i.decode(); return [i.naturalWidth, i.naturalHeight];
  });
  expect(taille).toEqual([200, 120]);
  expect(erreurs).toEqual([]);
});

test('applis au démarrage et notifications par appli', async ({ page }) => {
  const erreurs = await demarrer(page);
  await page.evaluate(async () => { const { openApp } = await import('/src/wm/wm.ts'); openApp('settings', 'systeme'); });
  const p = fenetre(page, 'Paramètres');
  await p.locator('[data-demarre]').selectOption('calc');
  await expect(p.locator('[data-demx="calc"]')).toBeVisible();
  await p.locator('[data-tg="notif:Calendrier"]').click();
  await expect(p.locator('[data-tg="notif:Calendrier"]')).toHaveAttribute('aria-pressed', 'false');
  await page.evaluate(async () => { const t = await import('/src/shell/toast.ts'); t.annonce('Calendrier', 'Rappel muet'); t.annonce('Discord', 'Message de Zoé'); });
  await expect(page.locator('.toast', { hasText: 'Message de Zoé' })).toBeVisible();
  await expect(page.locator('.toast', { hasText: 'Rappel muet' })).toHaveCount(0);
  await page.locator('#clk').click();
  await page.locator('#nlist [data-n]', { hasText: 'Message de Zoé' }).click({ button: 'right' });
  await page.locator('#ctx button', { hasText: 'Ne plus afficher celles de « Discord »' }).click();
  expect(await page.evaluate(() => JSON.parse(localStorage.getItem('lumen.set')!).muets)).toEqual(['Calendrier', 'Discord']);
  await p.locator('.tb button').last().click();
  await page.reload();
  await page.locator('#lock').click();
  await expect(fenetre(page, 'Calculatrice')).toBeVisible();
  expect(erreurs).toEqual([]);
});
