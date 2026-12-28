import { expect, test } from '@playwright/test';
import { demarrer, fenetre, ouvrir, pret } from './aide';

test('fichiers : créer, renommer, supprimer vers la corbeille, puis restaurer', async ({ page }) => {
  const erreurs = await demarrer(page);
  await ouvrir(page, 'Fichiers');
  const w = fenetre(page, 'Fichiers');
  await expect(w).toBeVisible();

  // Nouveau dossier
  await w.locator('[data-a="dir"]').click();
  await page.locator('.dlg input').fill('Projet test');
  await page.locator('.dlg .pri').click();
  await expect(w.locator('.fi[data-n="Projet test"]')).toBeVisible();

  // Renommer
  await w.locator('.fi[data-n="Projet test"]').click();
  await w.locator('[data-a="ren"]').click();
  await page.locator('.dlg input').fill('Projet renommé');
  await page.locator('.dlg .pri').click();
  await expect(w.locator('.fi[data-n="Projet renommé"]')).toBeVisible();

  // Supprimer : une confirmation, puis la corbeille
  await w.locator('.fi[data-n="Projet renommé"]').click();
  await w.locator('[data-a="del"]').click();
  await expect(page.locator('.dlg')).toBeVisible();
  await page.locator('.dlg .pri').click();
  await expect(w.locator('.fi[data-n="Projet renommé"]')).toHaveCount(0);

  // Corbeille : restaurer à l'emplacement d'origine
  await ouvrir(page, 'Corbeille');
  const c = fenetre(page, 'Corbeille');
  const ligne = c.locator('tr[data-id]', { hasText: 'Projet renommé' });
  await expect(ligne).toBeVisible();
  await ligne.click();
  await c.locator('[data-a="restore"]').click();
  await expect(ligne).toHaveCount(0);
  await fenetre(page, 'Fichiers').first().locator('.tb').click();
  await expect(w.locator('.fi[data-n="Projet renommé"]')).toBeVisible();
  expect(erreurs).toEqual([]);
});

test('fichiers : sélection multiple, liste triée, recherche et annulation', async ({ page }) => {
  const erreurs = await demarrer(page);
  await ouvrir(page, 'Fichiers');
  const w = fenetre(page, 'Fichiers');
  const creer = async (nom: string) => {
    await w.locator('[data-a="txt"]').click();
    await page.locator('.dlg input').fill(nom);
    await page.locator('.dlg .pri').click();
    await expect(w.locator(`.fi[data-n="${nom}"]`)).toBeVisible();
  };
  for (const n of ['essai 10.txt', 'essai 2.txt', 'essai 1.txt']) await creer(n);

  // Liste triée par nom, dans l'ordre des nombres, puis dans l'autre sens
  await w.locator('[data-a="view"]').click();
  const essais = w.locator('.fi[data-n^="essai"] .nm');
  await expect(essais).toHaveText(['essai 1.txt', 'essai 2.txt', 'essai 10.txt']);
  await w.locator('[data-s="name"]').click();
  await expect(essais).toHaveText(['essai 10.txt', 'essai 2.txt', 'essai 1.txt']);

  // Maj + clic : les trois ; suppression en une fois, puis Ctrl + Z
  await essais.nth(0).click();
  await essais.nth(2).click({ modifiers: ['Shift'] });
  await expect(w.locator('.fstat')).toContainText('3 sélectionnés');
  await page.keyboard.press('Delete');
  await expect(page.locator('.dlg p')).toContainText('ces 3 éléments');
  await page.locator('.dlg .pri').click();
  await expect(essais).toHaveCount(0);
  await w.locator('[data-a="undo"]').click();
  await expect(essais).toHaveCount(3);

  // Recherche dans les sous-dossiers
  await w.locator('.fq').fill('idées');
  await expect(w.locator('.fi')).toHaveCount(1);
  await expect(w.locator('.fi small')).toHaveText('Projets');

  // Toujours là après un rechargement (IndexedDB)
  await page.reload();
  await pret(page);
  await page.locator('#lock').click();
  await expect(w.locator('.fi[data-n="essai 2.txt"]')).toBeVisible();
  expect(erreurs).toEqual([]);
});

test('fichiers : les fichiers du localStorage sont repris dans IndexedDB', async ({ page }) => {
  await page.addInitScript(() => {
    if (sessionStorage.getItem('fait')) return;
    sessionStorage.setItem('fait', '1');
    localStorage.setItem('lumen.fs', JSON.stringify({ t: 'dir', c: { Documents: { t: 'dir', c: { 'ancien.txt': { t: 'txt', c: 'x'.repeat(5000) } } } } }));
  });
  await demarrer(page);
  await ouvrir(page, 'Fichiers');
  await expect(fenetre(page, 'Fichiers').locator('.fi[data-n="ancien.txt"]')).toBeVisible();
  expect(await page.evaluate(() => localStorage.getItem('lumen.fs'))).toBeNull();
  await fenetre(page, 'Fichiers').locator('.fi[data-n="ancien.txt"]').dblclick();
  await expect(fenetre(page, 'ancien.txt').locator('textarea')).toHaveValue('x'.repeat(5000));
});

test('fichiers : un grand dossier garde ses éléments, sa sélection et son défilement quand un fichier change', async ({ page }) => {
  await page.addInitScript(() => {
    if (localStorage.getItem('graine')) return;
    localStorage.setItem('graine', '1');
    const f: Record<string, unknown> = {}, d = (c: unknown) => ({ t: 'dir', c });
    for (let i = 0; i < 400; i++) f[`Document ${i}.txt`] = { t: 'txt', c: 'x', m: 1.76e12 };
    localStorage.setItem('lumen.fs', JSON.stringify(d({ Bureau: d({}), Documents: d(f), Images: d({}) })));
  });
  const erreurs = await demarrer(page);
  await ouvrir(page, 'Fichiers');
  const w = fenetre(page, 'Fichiers'), fi = w.locator('.fi'), un = (n: string) => w.locator(`.fi[data-n="${n}"]`);
  await expect(fi).toHaveCount(400);
  await un('Document 200.txt').click();
  await un('Document 201.txt').click({ modifiers: ['Control'] });
  await w.locator('.fgrid').evaluate(g => g.querySelectorAll('.fi').forEach(x => x.setAttribute('data-avant', '')));
  /** Place à l'écran de l'élément choisi. */
  const place = async () => (await un('Document 200.txt').boundingBox())!.y, avant = await place();
  const intact = async (ecart: number) => {
    await expect(w.locator('.fi.on')).toHaveCount(2);
    await expect(w.locator('.fstat')).toContainText('2 sélectionnés');
    expect(Math.abs(await place() - avant)).toBeLessThanOrEqual(ecart);
    await expect(w.locator('.fi:not([data-avant])')).toHaveCount(0);
  };

  // Un fichier créé dans un autre dossier, par une autre fenêtre : rien n'est recréé ici.
  await page.evaluate(async () => {
    const chemin = '/src/fs/index.ts', { fs } = await import(chemin);
    await fs().writeText(['Bureau', 'ailleurs.txt'], 'x');
  });
  await expect(page.locator('#icons .di', { hasText: 'ailleurs' })).toBeVisible();
  await intact(1);

  // Dans ce dossier : un seul élément de plus, à sa place dans l'ordre des noms.
  await page.evaluate(async () => {
    const chemin = '/src/fs/index.ts', { fs } = await import(chemin);
    await fs().writeText(['Documents', 'Document 1 bis.txt'], 'x');
  });
  await expect(fi).toHaveCount(401);
  await expect(w.locator('.fi:not([data-avant])')).toHaveCount(1);
  await un('Document 1 bis.txt').evaluate(x => x.setAttribute('data-avant', ''));
  // Il peut passer à la rangée voisine, pas plus.
  await intact(130);

  // Suppression des deux éléments choisis, puis annulation.
  await page.keyboard.press('Delete');
  await page.locator('.dlg .pri').click();
  await expect(fi).toHaveCount(399);
  await expect(w.locator('.fi:not([data-avant])')).toHaveCount(0);
  await w.locator('[data-a="undo"]').click();
  await expect(fi).toHaveCount(401);
  await expect(w.locator('.fi:not([data-avant])')).toHaveCount(2);

  // Renommé : la sélection suit le nouveau nom.
  await un('Document 200.txt').click();
  await page.keyboard.press('F2');
  await page.locator('.dlg input').fill('Zoé.txt');
  await page.locator('.dlg .pri').click();
  await expect(w.locator('.fi.on')).toHaveAttribute('data-n', 'Zoé.txt');
  await expect(fi.last()).toHaveAttribute('data-n', 'Zoé.txt');
  expect(erreurs).toEqual([]);
});
