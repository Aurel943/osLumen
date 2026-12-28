import { expect, test, type Page } from '@playwright/test';
import { demarrer, fenetre, ouvrir, pret } from './aide';

const icone = (page: Page, nom: string) => page.locator('#icons .di', { hasText: nom });
const centre = async (l: ReturnType<Page['locator']>): Promise<[number, number]> => { const b = (await l.boundingBox())!; return [b.x + b.width / 2, b.y + b.height / 2]; };
async function glisser(page: Page, de: [number, number], a: [number, number]): Promise<void> {
  await page.mouse.move(...de); await page.mouse.down();
  await page.mouse.move((de[0] + a[0]) / 2, (de[1] + a[1]) / 2, { steps: 4 }); await page.mouse.move(...a, { steps: 4 });
  await page.mouse.up();
}

test('bureau : sélection au rectangle, déplacement du groupe, places gardées', async ({ page }) => {
  const erreurs = await demarrer(page);
  const un = icone(page, 'Fichiers'), deux = icone(page, 'Corbeille');
  const a = (await un.boundingBox())!, b = (await deux.boundingBox())!;
  // Rectangle depuis le vide, à droite des deux premières icônes.
  await glisser(page, [a.x + a.width + 2, a.y + 4], [a.x + 6, b.y + b.height - 6]);
  await expect(page.locator('#icons .di.on')).toHaveCount(2);
  await glisser(page, await centre(un), [a.x + a.width / 2 + 400, a.y + a.height / 2 + 120]);
  await expect.poll(async () => (await un.boundingBox())!.x).toBeGreaterThan(a.x + 250);
  // Le groupe garde sa forme, une fois posé.
  await expect.poll(async () => Math.round((await deux.boundingBox())!.y - (await un.boundingBox())!.y)).toBe(Math.round(b.y - a.y));
  await page.waitForTimeout(300);
  const apres = (await un.boundingBox())!;
  await page.reload(); await pret(page); await page.locator('#lock').click();
  await expect.poll(async () => Math.round((await un.boundingBox())!.x)).toBe(Math.round(apres.x));
  // Un clic dans le vide vide la sélection ; les flèches et Entrée ouvrent.
  await un.click(); await page.keyboard.press('ArrowDown'); await page.keyboard.press('Enter');
  await expect(fenetre(page, 'Corbeille')).toBeVisible();
  expect(erreurs).toEqual([]);
});

test('bureau : une icône déposée sur un dossier y est rangée', async ({ page }) => {
  await demarrer(page);
  await page.evaluate(async () => { const { fs } = await import('/src/fs/index.ts'); const d = fs().special.desktop; await fs().mkdir([...d, 'Rangement']); await fs().writeText([...d, 'aranger.txt'], 'x'); });
  await expect(icone(page, 'aranger.txt')).toBeVisible();
  await glisser(page, await centre(icone(page, 'aranger.txt')), await centre(icone(page, 'Rangement')));
  await expect(icone(page, 'aranger.txt')).toHaveCount(0);
  await icone(page, 'Rangement').dblclick();
  await expect(fenetre(page, 'Rangement').locator('.fi[data-n="aranger.txt"]')).toBeVisible();
});

test('barre des tâches : épingler, réordonner, détacher', async ({ page }) => {
  const erreurs = await demarrer(page);
  const ordre = () => page.locator('#apps [data-app]').evaluateAll(l => l.map(b => (b as HTMLElement).dataset.app));
  await page.locator('#start').click();
  await page.locator('#pins [data-app=clock]').click({ button: 'right' });
  await page.locator('#ctx button', { hasText: 'Épingler à la barre' }).click();
  await expect.poll(ordre).toContain('clock');
  await page.keyboard.press('Escape');
  await glisser(page, await centre(page.locator('#apps [data-app=clock]')), await centre(page.locator('#apps [data-app=files]')));
  await expect.poll(async () => (await ordre())[0]).toBe('clock');
  // Glisser ne lance pas l'appli.
  await expect(page.locator('.win')).toHaveCount(0);
  await page.reload(); await pret(page); await page.locator('#lock').click();
  expect((await ordre())[0]).toBe('clock');
  await page.locator('#apps [data-app=clock]').click({ button: 'right' });
  await page.locator('#ctx button', { hasText: 'Détacher de la barre' }).click();
  await expect.poll(ordre).not.toContain('clock');
  expect(erreurs).toEqual([]);
});

test('barre des tâches : aperçu au survol, bureau affiché puis fenêtres remises', async ({ page }) => {
  await demarrer(page);
  await ouvrir(page, 'Calculatrice');
  await page.locator('#apps [data-app=calc]').hover();
  await expect(page.locator('#apv .apc')).toBeVisible();
  await page.locator('#showd').click();
  await expect(page.locator('.win.min')).toHaveCount(1);
  await page.locator('#showd').click();
  await expect(page.locator('.win.min')).toHaveCount(0);
  await page.locator('#apps [data-app=calc]').hover();
  await page.locator('#apv .ap-x').click();
  await expect(page.locator('.win:not(.closing)')).toHaveCount(0);
});

test('fenêtres : redimensionner par la gauche, place retenue, Échap ferme la question', async ({ page }) => {
  const erreurs = await demarrer(page);
  await ouvrir(page, 'Bloc-notes');
  const w = fenetre(page, 'Bloc-notes'), posee = () => w.evaluate(e => Promise.all(e.getAnimations().map(x => x.finished)).then(() => {}));
  await posee();
  const a = (await w.boundingBox())!;
  await glisser(page, [a.x + 1, a.y + a.height / 2], [a.x - 79, a.y + a.height / 2]);
  await expect.poll(async () => Math.round((await w.boundingBox())!.width)).toBe(Math.round(a.width) + 80);
  await w.locator('textarea').fill('brouillon');
  await w.locator('.b-x').click();
  await expect(w.locator('.dlg')).toContainText('Enregistrer');
  await page.keyboard.press('Escape');
  await expect(w.locator('.dlg')).toHaveCount(0);
  await w.locator('.b-x').click();
  await w.locator('.dlg [data-sans]').click();
  await expect(page.locator('.win:not(.closing)')).toHaveCount(0);
  await ouvrir(page, 'Bloc-notes');
  await expect.poll(async () => Math.round((await w.boundingBox())!.width)).toBe(Math.round(a.width) + 80);
  expect(erreurs).toEqual([]);
});

test('fichiers : précédent, suivant, lettre tapée, rectangle, glisser vers une autre fenêtre', async ({ page }) => {
  const erreurs = await demarrer(page);
  await page.evaluate(async () => { const { fs } = await import('/src/fs/index.ts'); await fs().mkdir(['Documents', 'Alpha']); await fs().writeText(['Documents', 'Alpha', 'un.txt'], '1'); await fs().writeText(['Documents', 'Alpha', 'zebre.txt'], '2'); });
  await ouvrir(page, 'Fichiers');
  const w = page.locator('.win').first();
  await w.locator('.fi[data-n=Alpha]').dblclick();
  await expect(w.locator('.fi[data-n="un.txt"]')).toBeVisible();
  await page.keyboard.press('z');
  await expect(w.locator('.fi.on')).toHaveAttribute('data-n', 'zebre.txt');
  await page.keyboard.press('Alt+ArrowLeft');
  await expect(w.locator('.fi[data-n=Alpha]')).toHaveClass(/on/);
  await w.locator('[data-a=suiv]').click();
  await expect(w.locator('.fi[data-n="un.txt"]')).toBeVisible();
  const g = (await w.locator('.fgrid').boundingBox())!;
  await glisser(page, [g.x + g.width - 40, g.y + g.height - 30], [g.x + 14, g.y + 14]);
  await expect(w.locator('.fi.on')).toHaveCount(2);
  // Vers une deuxième fenêtre, dans le vide.
  await page.evaluate(async () => { const { openApp } = await import('/src/wm/wm.ts'); openApp('files', ['Images']); });
  const w2 = page.locator('.win').nth(1);
  await expect(w2.locator('.fgrid')).toBeVisible();
  await page.evaluate(async () => { const { W, snapUser } = await import('/src/wm/wm.ts'); const [a, b] = Object.values(W); snapUser(a, 'l'); snapUser(b, 'r'); });
  await page.waitForTimeout(400); await page.keyboard.press('Escape');
  await w.locator('.fi[data-n="un.txt"]').dragTo(w2.locator('.fgrid'));
  await expect(w2.locator('.fi[data-n="un.txt"]')).toBeVisible();
  await expect(w.locator('.fi[data-n="un.txt"]')).toHaveCount(0);
  expect(erreurs).toEqual([]);
});

test('menu Démarrer : calcul, réglage, flèches et saisie directe', async ({ page }) => {
  const erreurs = await demarrer(page);
  await page.locator('#start').click();
  await page.locator('#q').fill('12,5*(3+4)');
  await expect(page.locator('#mres .sel')).toContainText('= 87,5');
  await page.locator('#q').fill('');
  await page.keyboard.press('ArrowDown'); await page.keyboard.press('ArrowRight');
  await expect(page.locator('#pins .pin').nth(1)).toBeFocused();
  // Taper revient à la recherche.
  await page.keyboard.type('fond d');
  await expect(page.locator('#q')).toHaveValue('fond d');
  await expect(page.locator('#mres .sel')).toContainText('Fond d’écran');
  await page.keyboard.press('Enter');
  await expect(fenetre(page, 'Paramètres').locator('.walls')).toBeVisible();
  expect(erreurs).toEqual([]);
});

test('visionneuse : zoom, image suivante ; bloc-notes : ouvrir un texte', async ({ page }) => {
  const erreurs = await demarrer(page);
  await page.evaluate(async () => {
    const { fs } = await import('/src/fs/index.ts'), { openApp } = await import('/src/wm/wm.ts');
    const c = document.createElement('canvas'); c.width = 1600; c.height = 900; c.getContext('2d')!.fillRect(0, 0, 1600, 900);
    for (const n of ['v1.png', 'v2.png']) await fs().writeImage(['Images', n], c.toDataURL());
    await fs().writeText(['Documents', 'lu.txt'], 'texte lu');
    openApp('viewer', ['Images', 'v1.png']);
  });
  const w = fenetre(page, 'Visionneuse');
  await expect(w.locator('.vwi')).toContainText('1600 × 900');
  const z = await w.locator('.vwz').textContent();
  await page.keyboard.press('+');
  await expect(w.locator('.vwz')).not.toHaveText(z!);
  await page.keyboard.press('ArrowRight');
  await expect(w.locator('.tt')).toContainText('v2.png');
  await w.locator('.b-x').click();
  await ouvrir(page, 'Bloc-notes');
  const n = fenetre(page, 'Bloc-notes');
  await expect(n.locator('textarea')).toBeFocused();
  await page.keyboard.press('Control+o');
  await n.locator('.dlg form>input').fill('lu');
  await page.keyboard.press('Enter');
  await expect(n.locator('textarea')).toHaveValue('texte lu');
  expect(erreurs).toEqual([]);
});

test('menu Démarrer : épingler, ranger à la souris et au clavier, annuler', async ({ page }) => {
  const erreurs = await demarrer(page);
  const ordre = () => page.locator('#pins .pin').evaluateAll(l => l.map(b => (b as HTMLElement).dataset.app));
  const pin = (a: string) => page.locator(`#pins [data-app=${a}]`), choix = (t: string) => page.locator('#ctx button', { hasText: t }).click();
  await page.locator('#start').click();
  await expect(pin('files')).toBeVisible();
  const origine = await ordre();
  // Glisser : l'appli prend la place visée, sans s'ouvrir, et le menu reste là.
  await page.waitForTimeout(300);
  await glisser(page, await centre(pin('paint')), await centre(pin('assistant')));
  await expect.poll(async () => (await ordre()).slice(0, 3)).toEqual(['paint', 'assistant', 'files']);
  await expect(page.locator('.win')).toHaveCount(0);
  await expect(page.locator('#menu')).toBeVisible();
  // Au clavier : l'appli déplacée garde le focus.
  await pin('paint').focus();
  await page.keyboard.press('Control+ArrowRight'); await page.keyboard.press('Control+ArrowDown');
  await expect.poll(async () => (await ordre()).indexOf('paint')).toBe(7);
  await expect(pin('paint')).toBeFocused();
  // Retirer, puis remettre depuis « Toutes les applis ».
  await pin('files').click({ button: 'right' }); await choix('Retirer du menu Démarrer');
  await expect(pin('files')).toHaveCount(0);
  await page.locator('#allB').click();
  await page.locator('#alist [data-app=files]').click({ button: 'right' }); await choix('Épingler au menu Démarrer');
  await page.locator('#allX').click();
  await expect.poll(async () => (await ordre()).at(-1)).toBe('files');
  await pin('files').click({ button: 'right' }); await choix('Mettre en premier');
  await expect.poll(async () => (await ordre())[0]).toBe('files');
  // Gardé après un redémarrage.
  const garde = await ordre();
  await page.reload(); await pret(page); await page.locator('#lock').click();
  await page.locator('#start').click();
  await expect.poll(ordre).toEqual(garde);
  // Clic droit dans le vide : l'essentiel, annulable, puis les applis d'origine.
  const titre = page.locator('#home h4').first();
  await titre.click({ button: 'right', position: { x: 5, y: 5 } }); await choix('Seulement l’essentiel');
  await expect.poll(async () => (await ordre()).length).toBe(9);
  await page.evaluate(async () => { const m = await import('/src/core/historique.ts'); await m.defaire(m.dernier('bureau')!.id); });
  await expect.poll(async () => [...await ordre()].sort()).toEqual([...garde].sort());
  await titre.click({ button: 'right', position: { x: 5, y: 5 } }); await choix('Applis d’origine');
  await expect.poll(ordre).toEqual(origine);
  expect(erreurs).toEqual([]);
});

for (const [width, height] of [[1280, 800], [1024, 600], [640, 400]]) test(`menu Démarrer : tient dans un écran ${width} × ${height}`, async ({ page }) => {
  await page.setViewportSize({ width, height });
  await demarrer(page);
  await page.evaluate(async () => { const { fs } = await import('/src/fs/index.ts'), { addRecent } = await import('/src/fs/recent.ts'); for (let i = 0; i < 6; i++) { const p = ['Documents', `r${i}.txt`]; await fs().writeText(p, 'x'); addRecent(p); } });
  await page.locator('#start').click();
  await expect(page.locator('#recent .row1')).toHaveCount(6);
  const dedans = async () => { const b = (await page.locator('#menu').boundingBox())!; return b.y >= 0 && b.y + b.height <= height; };
  await expect.poll(dedans).toBe(true);
  await expect(page.locator('#q')).toBeInViewport({ ratio: 1 });
  await expect(page.locator('#pw')).toBeInViewport({ ratio: 1 });
  // Tout reste accessible en défilant.
  for (const l of [page.locator('#pins .pin').last(), page.locator('#recent .row1').last()]) { await l.scrollIntoViewIfNeeded(); await expect(l).toBeInViewport({ ratio: 0.9 }); }
  await page.locator('#allB').scrollIntoViewIfNeeded(); await page.locator('#allB').click();
  await expect.poll(dedans).toBe(true);
  await page.locator('#q').fill('a');
  await expect(page.locator('#mres .row1').nth(5)).toBeAttached();
  await expect.poll(dedans).toBe(true);
  await expect(page.locator('#q')).toBeInViewport({ ratio: 1 });
});
