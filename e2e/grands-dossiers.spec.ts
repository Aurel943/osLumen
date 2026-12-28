import { expect, test, type Locator, type Page } from '@playwright/test';
import { demarrer, ouvrir } from './aide';

const NB = 1500;
/** Noms courts et longs mêlés : les rangées n'ont pas toutes la même hauteur. */
const nom = (i: number) => `${String(i).padStart(4, '0')}${i % 7 === 3 ? ' compte rendu de la réunion du conseil avec un nom très long' : ''}.txt`;

/** Ouvre Documents, qui contient NB fichiers et deux dossiers. */
async function grand(page: Page): Promise<{ w: Locator; g: Locator; un: (i: number) => Locator; erreurs: string[] }> {
  await page.addInitScript(noms => {
    if (localStorage.getItem('graine')) return;
    localStorage.setItem('graine', '1');
    const f: Record<string, unknown> = {}, d = (c: unknown) => ({ t: 'dir', c });
    for (const n of noms) f[n] = { t: 'txt', c: 'x', m: 1.76e12 };
    f['A vide'] = d({}); f['B petit'] = d({ 'seul.txt': { t: 'txt', c: 'x' } });
    localStorage.setItem('lumen.fs', JSON.stringify(d({ Bureau: d({}), Documents: d(f), Images: d({}) })));
  }, Array.from({ length: NB }, (_, i) => nom(i)));
  const erreurs = await demarrer(page);
  await ouvrir(page, 'Fichiers');
  const w = page.locator('.win').first(), g = w.locator('.fgrid');
  await expect(w.locator('.fstat')).toHaveText(`${NB + 2} éléments`);
  await w.evaluate(e => Promise.all(e.getAnimations().map(x => x.finished)));
  return { w, g, un: i => w.locator(`.fi[data-n="${nom(i)}"]`), erreurs };
}
/** Deux images : le défilement est traité. */
const image = (g: Locator) => g.evaluate(() => new Promise<void>(ok => requestAnimationFrame(() => requestAnimationFrame(() => ok()))));
/** Ce qu'on voit : aucun trou dans la partie visible, et peu d'éléments dans la page. */
async function plein(g: Locator): Promise<void> {
  await image(g);
  const v = await g.evaluate(e => {
    const z = e.getBoundingClientRect(), l = [...e.querySelectorAll('.fi')].map(x => x.getBoundingClientRect());
    return { nb: l.length, haut: Math.min(...l.map(r => r.top)) - z.top, bas: z.top + e.clientHeight - Math.max(...l.map(r => r.bottom)), y: e.scrollTop, reste: e.scrollHeight - e.clientHeight - e.scrollTop };
  });
  expect(v.nb).toBeLessThan(400);
  if (v.y > 40) expect(v.haut).toBeLessThanOrEqual(0);
  if (v.reste > 20) expect(v.bas).toBeLessThanOrEqual(0); else expect(v.bas).toBeLessThan(20);
}

test('grand dossier : défiler ne laisse aucun trou et montre tout, dans l’ordre', async ({ page }) => {
  const { w, g, un, erreurs } = await grand(page);
  for (const liste of [false, true]) {
    if (liste) { await g.evaluate(e => { e.scrollTop = 0; }); await w.locator('[data-a="view"]').click(); }
    await expect(g).toHaveClass(liste ? /list/ : /^((?!list).)*$/);
    // Sauts partout, puis retour au début.
    for (const p of [.5, .1, .93, 1, .4, 0]) { await g.evaluate((e, x) => { e.scrollTop = x * (e.scrollHeight - e.clientHeight); }, p); await plein(g); }
    await expect(un(0)).toBeInViewport();
    // De haut en bas par pas : chaque élément passe, une seule fois et dans l'ordre.
    const vus = await g.evaluate(async e => {
      const l: string[] = [];
      for (let avant = -1; e.scrollTop !== avant;) {
        const z = e.getBoundingClientRect();
        for (const x of e.querySelectorAll<HTMLElement>('.fi')) { const r = x.getBoundingClientRect(); if (r.bottom > z.top && r.top < z.top + e.clientHeight && !l.includes(x.dataset.n!)) l.push(x.dataset.n!); }
        avant = e.scrollTop; e.scrollTop += e.clientHeight * .8;
        await new Promise(ok => requestAnimationFrame(() => requestAnimationFrame(ok)));
      }
      return l;
    });
    expect(vus).toEqual(['A vide', 'B petit', ...Array.from({ length: NB }, (_, i) => nom(i))]);
  }
  expect(erreurs).toEqual([]);
});

test('grand dossier : remonter après un saut ne fait pas sauter la liste', async ({ page }) => {
  const { g } = await grand(page);
  await g.evaluate(e => { e.scrollTop = e.scrollHeight * .6; });
  await image(g);
  // À chaque pas de 40 px, un élément déjà visible descend de 40 px, ni plus ni moins, même si les rangées découvertes au-dessus sont plus hautes que prévu.
  const ecarts = await g.evaluate(async e => {
    const l: number[] = [], deux = () => new Promise(ok => requestAnimationFrame(() => requestAnimationFrame(ok)));
    for (let i = 0; i < 60; i++) {
      const z = e.getBoundingClientRect(), x = [...e.querySelectorAll<HTMLElement>('.fi')].find(f => f.getBoundingClientRect().top > z.top)!, y = x.getBoundingClientRect().top;
      e.scrollTop -= 40; await deux();
      l.push(Math.abs(x.getBoundingClientRect().top - y - 40));
    }
    return l;
  });
  expect(Math.max(...ecarts)).toBeLessThanOrEqual(1);
  await page.waitForTimeout(400);
  await plein(g);
});

test('grand dossier : clavier, sélection et rectangle au-delà de l’écran', async ({ page }) => {
  const { w, g, un, erreurs } = await grand(page), etat = w.locator('.fstat');
  await un(0).click();
  // Fin, Début, page suivante : l'élément est créé, montré, et garde le clavier.
  await page.keyboard.press('End');
  await expect(un(NB - 1)).toBeInViewport(); await expect(un(NB - 1)).toBeFocused(); await expect(un(NB - 1)).toHaveClass(/on/);
  await page.keyboard.press('Home');
  await expect(w.locator('.fi[data-n="A vide"]')).toBeInViewport();
  for (let i = 0; i < 8; i++) await page.keyboard.press('PageDown');
  await expect(w.locator('.fi.on')).toBeInViewport(); await plein(g);
  // Lettres tapées : le nom est loin de l'écran.
  await page.keyboard.type('1234');
  await expect(un(1234)).toBeInViewport(); await expect(un(1234)).toBeFocused();
  // Le clavier reprend là où il était, même si l'élément a quitté la page entre-temps.
  await g.evaluate(e => { e.scrollTop = 0; });
  await expect(un(1234)).toHaveCount(0);
  await page.keyboard.press('ArrowRight');
  await expect(un(1235)).toBeFocused(); await expect(un(1235)).toBeInViewport();
  // Maj + clic d'un bout à l'autre, puis Ctrl + A : tout compte, à l'écran ou non.
  await un(1235).click();
  await g.evaluate(e => { e.scrollTop = 0; });
  await un(5).click({ modifiers: ['Shift'] });
  await expect(etat).toContainText('1231 sélectionnés');
  await g.evaluate(e => { e.scrollTop = e.scrollHeight / 3; }); await image(g);
  expect(await g.evaluate(e => e.querySelectorAll('.fi:not(.on)').length)).toBe(0);
  await page.keyboard.press('Control+a');
  await expect(etat).toContainText(`${NB + 2} sélectionnés`);
  await page.keyboard.press('Escape');
  await expect(w.locator('.fi.on')).toHaveCount(0);

  // Rectangle depuis la marge de gauche, la liste défilant sous la souris : les rangées sorties de la page restent prises.
  await g.evaluate(e => { e.scrollTop = 0; }); await image(g);
  const z = (await g.boundingBox())!;
  await page.mouse.move(z.x + 3, z.y + 3); await page.mouse.down(); await page.mouse.move(z.x + 60, z.y + 60, { steps: 3 });
  await g.evaluate(async e => { for (let i = 0; i < 20; i++) { e.scrollTop += 200; await new Promise(ok => requestAnimationFrame(ok)); } });
  await page.mouse.move(z.x + z.width - 30, z.y + 200, { steps: 3 }); await image(g);
  await page.mouse.up();
  await expect(w.locator('.fi[data-n="A vide"]')).toHaveCount(0);
  const n = parseInt((await etat.textContent())!.split(' · ')[1]);
  expect(n).toBeGreaterThan(100);
  // Tout ce qui est pris se suit depuis le début.
  await g.evaluate(e => { e.scrollTop = 0; });
  await expect(w.locator('.fi[data-n="A vide"]')).toHaveClass(/on/);
  await page.keyboard.press('Control+c');
  await expect(etat).toContainText(`${n} éléments copiés`);
  expect(erreurs).toEqual([]);
});

test('grand dossier : ce qu’on regarde reste en place', async ({ page }) => {
  const { w, g, un, erreurs } = await grand(page);
  const y = async (i: number) => Math.round((await un(i).boundingBox())!.y);
  await g.evaluate(e => { e.scrollTop = 0; });
  await un(0).click(); await page.keyboard.type('0700'); await expect(un(700)).toBeInViewport();
  const avant = await y(700);

  // Un fichier de plus dans le dossier, avant l'écran, puis un de moins : au plus une rangée d'écart.
  const ecrire = (n: string) => page.evaluate(async x => { const c = '/src/fs/index.ts', { fs } = await import(c); await fs().writeText(['Documents', x], 'x'); }, n);
  await ecrire('0001 bis.txt');
  await expect(w.locator('.fstat')).toContainText(`${NB + 3} éléments`);
  await image(g);
  expect(Math.abs(await y(700) - avant)).toBeLessThanOrEqual(130);
  await expect(un(700)).toHaveClass(/on/); await expect(un(700)).toBeFocused();

  // Un dossier, puis Précédent : même endroit, même sélection. Icônes ou liste : le même fichier reste visible.
  const ici = await y(700);
  await w.locator('.fside button', { hasText: 'Images' }).click();
  await expect(w.locator('.empty')).toBeVisible();
  await page.keyboard.press('Alt+ArrowLeft');
  await expect(un(700)).toHaveClass(/on/);
  expect(Math.abs(await y(700) - ici)).toBeLessThanOrEqual(1);
  const premier = () => g.evaluate(e => { const z = e.getBoundingClientRect(), t = z.top + (e.querySelector<HTMLElement>('.fhead')?.offsetHeight ?? 0) - 1; return [...e.querySelectorAll<HTMLElement>('.fi')].find(x => x.getBoundingClientRect().top >= t)!.dataset.n!; });
  await w.locator('[data-a="view"]').click(); await plein(g);
  const p = parseInt(await premier());
  expect(Math.abs(p - 695)).toBeLessThan(25);

  // Fenêtre agrandie puis rétablie : les colonnes changent, pas l'endroit.
  await w.locator('[data-a="view"]').click(); await plein(g);
  const q = parseInt(await premier());
  for (let i = 0; i < 3; i++) { await w.locator('.tb').dblclick({ position: { x: 200, y: 10 } }); await page.waitForTimeout(350); await plein(g); }
  await w.locator('.tb').dblclick({ position: { x: 200, y: 10 } }); await page.waitForTimeout(350); await plein(g);
  expect(Math.abs(parseInt(await premier()) - q)).toBeLessThan(15);

  // Le dossier vide, à partir du bas du grand : rien ne reste de l'ancien défilement.
  await page.keyboard.press('Home'); await page.keyboard.press('Enter');
  await expect(w.locator('.empty')).toBeVisible();
  await expect(w.locator('.cale')).toHaveCount(0);
  expect(erreurs).toEqual([]);
});

test('grand dossier : déposer un fichier dans un dossier après un long défilement', async ({ page }) => {
  const { w, g, un, erreurs } = await grand(page);
  await g.evaluate(e => { e.scrollTop = 3000; }); await image(g);
  const pris = await g.evaluate(e => { const z = e.getBoundingClientRect(); return [...e.querySelectorAll<HTMLElement>('.fi')].find(x => x.getBoundingClientRect().top > z.top + 20)!.dataset.n!; });
  const a = (await w.locator(`.fi[data-n="${pris}"]`).boundingBox())!;
  await page.mouse.move(a.x + 40, a.y + 30); await page.mouse.down(); await page.mouse.move(a.x + 60, a.y + 50, { steps: 4 });
  // La liste remonte tout en haut pendant le glissé : l'élément tenu reste dans la page.
  await g.evaluate(e => { e.scrollTop = 0; }); await image(g);
  await expect(w.locator(`.fi[data-n="${pris}"]`)).toHaveCount(1);
  const d = (await w.locator('.fi[data-n="B petit"]').boundingBox())!;
  await page.mouse.move(d.x + 30, d.y + 30, { steps: 5 }); await page.mouse.up();
  await expect(w.locator('.fstat')).toContainText(`${NB + 1} éléments`);
  await w.locator('.fi[data-n="B petit"]').dblclick();
  await expect(w.locator(`.fi[data-n="${pris}"]`)).toBeVisible();
  await expect(un(0)).toHaveCount(0);
  expect(erreurs).toEqual([]);
});
