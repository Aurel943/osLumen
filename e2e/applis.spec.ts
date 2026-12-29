import { expect, test, type Page } from '@playwright/test';
import { demarrer, fenetre, ouvrir, pret } from './aide';

/** Remplace la fenêtre d'impression : on vérifie ce qui irait sur le papier. */
const sansImprimante = (page: Page) => page.addInitScript(() => { (window as unknown as { imprime: number }).imprime = 0; window.print = () => { (window as unknown as { imprime: number }).imprime++; }; });
const pagesPdf = async (page: Page) => (await page.pdf({ preferCSSPageSize: true })).toString('latin1').match(/\/Type\s*\/Page\b/g)?.length;

test('bloc-notes : rechercher, remplacer, imprimer', async ({ page }) => {
  await sansImprimante(page);
  const erreurs = await demarrer(page);
  await ouvrir(page, 'Bloc-notes');
  const w = fenetre(page, /Bloc-notes/), ta = w.locator('textarea');
  await ta.fill('Un chat, deux chats.\n'.repeat(80) + 'Chat final');
  await ta.press('Control+f');
  await w.locator('.nq').fill('chat');
  await expect(w.locator('.nn')).toHaveText(/^\d+\/161$/);
  await w.locator('.nq').press('Enter');
  await w.locator('[data-f=case]').click();
  await expect(w.locator('.nn')).toHaveText(/\/160$/);
  await w.locator('.nr').fill('chien');
  await w.locator('[data-f=all]').click();
  await expect(ta).toHaveValue(/^Un chien, deux chiens\.[\s\S]*Chat final$/);
  await ta.press('Control+z');
  await expect(ta).toHaveValue(/^Un chat, deux chats\./);
  await w.locator('[data-a=print]').click();
  await expect.poll(() => page.evaluate(() => (window as unknown as { imprime: number }).imprime)).toBe(1);
  expect(await pagesPdf(page)).toBeGreaterThan(1);
  expect(erreurs).toEqual([]);
});

test('bloc-notes : le texte non enregistré survit à une coupure', async ({ page }) => {
  const erreurs = await demarrer(page);
  await ouvrir(page, 'Bloc-notes');
  await fenetre(page, /Bloc-notes/).locator('textarea').fill('Texte important');
  await page.waitForTimeout(900);
  await page.reload();
  await pret(page);
  await page.locator('#lock').click();
  const w = fenetre(page, /Bloc-notes/);
  await expect(w).toHaveCount(1);
  await expect(w.locator('textarea')).toHaveValue('Texte important');
  await expect(w.locator('.nrec')).toBeVisible();
  // Abandonné, il ne revient pas
  await w.locator('[data-a=drop]').click();
  await w.locator('.dlg .pri').click();
  await expect(w.locator('textarea')).toHaveValue('');
  expect(await page.evaluate(() => localStorage.getItem('lumen.brouillons'))).toBeNull();
  expect(erreurs).toEqual([]);
});

test('calendrier : répéter, modifier, retirer une date, exporter et importer', async ({ page }) => {
  await page.clock.install({ time: new Date('2026-12-21T10:00:00+01:00') });
  const erreurs = await demarrer(page);
  await ouvrir(page, 'Calendrier');
  const w = fenetre(page, 'Calendrier');
  await w.locator('[name=t]').fill('Sport');
  await w.locator('[name=h]').fill('18:00');
  await w.locator('[name=p]').selectOption('week');
  await w.locator('form .pri').click();
  await expect(w.locator('.cl-g .ev', { hasText: 'Sport' })).toHaveCount(3);
  await w.locator('[data-d="2026-12-28"]').click();
  await w.locator('[data-del]').click();
  await w.locator('.dlg .pri').click();
  await expect(w.locator('.cl-g .ev', { hasText: 'Sport' })).toHaveCount(2);
  await w.locator('[data-d="2026-12-21"]').click();
  await w.locator('.ed').click();
  await w.locator('[name=t]').fill('Piscine');
  await w.locator('form .pri').click();
  await expect(w.locator('.cl-g .ev', { hasText: 'Piscine' })).toHaveCount(2);
  await w.locator('[data-a=exp]').click();
  await expect(page.locator('.toast', { hasText: 'Calendrier exporté' })).toBeVisible();
  // Suppression de la série, puis import du fichier exporté depuis Fichiers
  await w.locator('.ed').click();
  await w.locator('[data-series]').click();
  await w.locator('.dlg .pri').click();
  await expect(w.locator('.cl-g .ev')).toHaveCount(0);
  await ouvrir(page, 'Fichiers');
  await fenetre(page, 'Fichiers').locator('.fi[data-n="Calendrier.ics"]').dblclick();
  await w.locator('.dlg .pri').click();
  await expect(w.locator('.cl-g .ev', { hasText: 'Piscine' })).toHaveCount(2);
  expect(erreurs).toEqual([]);
});

test('horloge : une alarme sonne par-dessus l’écran verrouillé, une seule fois', async ({ page }) => {
  await page.clock.install({ time: new Date('2026-12-21T07:28:00+01:00') });
  const erreurs = await demarrer(page);
  await ouvrir(page, 'Horloge');
  const w = fenetre(page, 'Horloge');
  await w.locator('.alf [name=t]').fill('07:30');
  await w.locator('.alf [name=l]').fill('Réveil');
  await w.locator('.alf .pri').click();
  await page.keyboard.press('Control+Alt+l');
  await expect(page.locator('#lock')).not.toHaveClass(/up/);
  await page.clock.fastForward(125_000);
  const r = page.locator('#ring .ringc');
  await expect(r).toContainText('Réveil');
  await r.locator('[data-stop]').click();
  await page.clock.fastForward(5_000);
  await expect(r).toHaveCount(0);
  await expect(w.locator('.als .tg')).toHaveAttribute('aria-pressed', 'false');
  expect(erreurs).toEqual([]);
});

test('dessin : formes, annulation, enregistrement et réouverture', async ({ page }) => {
  const erreurs = await demarrer(page);
  await ouvrir(page, 'Dessin');
  const w = fenetre(page, /Dessin/), cv = w.locator('canvas');
  const noirs = () => cv.evaluate((c: HTMLCanvasElement) => { const d = c.getContext('2d')!.getImageData(0, 0, c.width, c.height).data; let n = 0; for (let i = 0; i < d.length; i += 4) if (d[i] < 60) n++; return n; });
  await w.locator('[data-t=rect]').click();
  const b = (await cv.boundingBox())!;
  await page.mouse.move(b.x + 50, b.y + 50); await page.mouse.down(); await page.mouse.move(b.x + 150, b.y + 120, { steps: 4 }); await page.mouse.up();
  const cadre = await noirs();
  expect(cadre).toBeGreaterThan(1000);
  await w.locator('[data-t=fill]').click();
  await page.mouse.click(b.x + 100, b.y + 85);
  expect(await noirs()).toBeGreaterThan(6500);
  await page.keyboard.press('Control+z');
  expect(await noirs()).toBe(cadre);
  await page.keyboard.press('Control+z');
  expect(await noirs()).toBe(0);
  await w.locator('[data-a=redo]').click();
  expect(await noirs()).toBe(cadre);
  await w.locator('[data-a=save]').click();
  await w.locator('.dlg input').fill('essai');
  await w.locator('.dlg .pri').click();
  await expect(w.locator('.tt')).toHaveText('essai.png – Dessin');
  await w.locator('[data-a=open]').click();
  await w.locator('.plist button', { hasText: 'essai.png' }).click();
  await expect(w.locator('.cv.img')).toBeVisible();
  expect(await noirs()).toBe(cadre);
  expect(erreurs).toEqual([]);
});

test('lecteur PDF : impression d’une partie des pages', async ({ page }) => {
  await sansImprimante(page);
  const erreurs = await demarrer(page);
  // Un vrai PDF de trois pages, fabriqué par le navigateur
  const autre = await page.context().newPage();
  await autre.setContent('<h1>Un</h1><h1 style="break-before:page">Deux</h1><h1 style="break-before:page">Trois</h1>');
  const pdf = await autre.pdf({ format: 'A4' });
  await autre.close();
  await ouvrir(page, 'Lecteur PDF');
  const w = fenetre(page, 'Lecteur PDF');
  await w.locator('input[type=file]').setInputFiles({ name: 'trois.pdf', mimeType: 'application/pdf', buffer: pdf });
  await expect(w.locator('.pg')).toHaveText(/sur 3/);
  await w.locator('[data-print]').click();
  await w.locator('.dlg input').fill('1, 3');
  await w.locator('.dlg .pri').click();
  await expect.poll(() => page.evaluate(() => (window as unknown as { imprime: number }).imprime)).toBe(1);
  await expect(page.locator('#print img')).toHaveCount(2);
  expect(await pagesPdf(page)).toBe(2);
  expect(erreurs).toEqual([]);
});

test('lecteur PDF : chercher un mot, sélectionner et copier', async ({ page, context }) => {
  await context.grantPermissions(['clipboard-read', 'clipboard-write']);
  const erreurs = await demarrer(page);
  const autre = await context.newPage();
  await autre.setContent(`<body style="font:20px sans-serif"><p>Première ligne à copier.</p><p>Deuxième ligne.</p>${'<p style="break-before:page">Une page au milieu.</p>'.repeat(40)}<p style="break-before:page">Un <b>élé</b>phant à la fin, un ELEPHANT.</p>`);
  const pdf = await autre.pdf({ format: 'A4' });
  await autre.close();
  await ouvrir(page, 'Lecteur PDF');
  const w = fenetre(page, 'Lecteur PDF');
  await w.locator('input[type=file]').setInputFiles({ name: 'long.pdf', mimeType: 'application/pdf', buffer: pdf });
  await expect(w.locator('.pg')).toHaveText(/sur 42/);
  const presse = () => page.evaluate(() => navigator.clipboard.readText());

  // Sélection à la souris, copiée avec Ctrl + C, gardée après un zoom
  const l = w.locator('.textLayer span', { hasText: 'Première ligne' }), b = (await l.boundingBox())!;
  await page.mouse.move(b.x + 1, b.y + b.height / 2); await page.mouse.down();
  await page.mouse.move(b.x + b.width - 1, b.y + b.height / 2, { steps: 6 });
  // Un détour dans le vide, sous la ligne, ne prend pas toute la page
  await page.mouse.move(b.x + b.width + 5, b.y + b.height + 4, { steps: 4 }); await page.mouse.up();
  const sel = () => page.evaluate(() => getSelection()!.toString().trim());
  expect(await sel()).toMatch(/^Première ligne à copier/);
  expect(await sel()).not.toContain('Deuxième');
  await w.locator('[data-z="+"]').click();
  await expect(w.locator('.zv')).toHaveText(/%/);
  await page.keyboard.press('Control+c');
  await expect.poll(presse).toMatch(/^Première ligne à copier/);

  // Recherche sans accent, dans une page pas encore dessinée ; un mot en deux morceaux est surligné en entier
  await page.keyboard.press('Control+f');
  await w.locator('.pq').fill('elephant');
  await expect(w.locator('.nn')).toHaveText('1/2');
  await expect(w.locator('.pg')).toHaveText(/Page 42/);
  await expect(w.locator('.phl .on').first()).toBeInViewport();
  await w.locator('.pq').press('Enter');
  await expect(w.locator('.nn')).toHaveText('2/2');
  await w.locator('.pq').press('Enter');
  await expect(w.locator('.nn')).toHaveText('1/2');
  await w.locator('.pq').fill('girafe');
  await expect(w.locator('.nn')).toHaveText('Aucun résultat');
  await w.locator('.pq').press('Escape');
  await expect(w.locator('.pdfs')).toBeHidden();
  await expect(w.locator('.phl i')).toHaveCount(0);

  // Tout sélectionner prend aussi les pages jamais affichées
  await page.keyboard.press('Control+a');
  await page.keyboard.press('Control+c');
  await expect.poll(async () => (await presse()).match(/Une page au milieu/g)?.length).toBe(40);
  expect(erreurs).toEqual([]);
});
