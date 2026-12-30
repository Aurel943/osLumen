import { expect, test } from '@playwright/test';
import { demarrer, fenetre } from './aide';

test.beforeEach(async ({ page }) => { await page.clock.setFixedTime(new Date('2026-11-11T14:20:00+01:00')); });

test('assistant : réglage annulable, fichier retrouvé, rappel noté', async ({ page }) => {
  const erreurs = await demarrer(page);
  await page.evaluate(async () => {
    const m = '/src/fs/index.ts', f = (await import(m)).fs();
    await f.writeText(['Documents', 'Facture EDF mars.txt'], 'Total 84 euros'); await f.writeText(['Documents', 'Facture eau juin.txt'], 'Total 31 euros');
    const w = '/src/wm/wm.ts'; (await import(w)).openApp('assistant');
  });
  const w = fenetre(page, 'Assistant'), q = w.getByRole('textbox', { name: 'Votre demande' }), bulle = w.locator('.asst-b:not(.moi)').last();
  const dire = async (t: string) => { await q.fill(t); await q.press('Enter'); };
  await dire('Mets le mode nuit à 22 h');
  await expect(bulle).toContainText('chaque jour à 22 h');
  const reglage = () => page.evaluate(async () => { const m = '/src/settings/state.ts', { S } = await import(m); return [S.nightAuto, S.nightFrom]; });
  expect(await reglage()).toEqual([true, '22:00']);
  await bulle.getByRole('button', { name: 'Annuler' }).click();
  await expect(bulle.getByRole('button', { name: 'Annulé' })).toBeVisible();
  expect(await reglage()).toEqual([false, '21:00']);

  await dire('retrouve ma facture de mars');
  await expect(bulle.locator('.asst-r')).toHaveCount(1);
  await expect(bulle.locator('.asst-r')).toContainText('Facture EDF mars.txt');
  await dire('rappelle-moi d’appeler Léa demain à 18 h');
  await expect(bulle).toContainText('« Appeler Léa », demain à 18 h');
  await dire('qu’ai-je prévu demain ?');
  await expect(bulle).toContainText('18 h : Appeler Léa');
  await dire('raconte-moi une histoire');
  await expect(bulle).toContainText('Je ne sais pas faire ça');
  await dire('ouvre le premier');
  await expect(fenetre(page, 'Facture EDF mars.txt')).toBeVisible();
  expect(erreurs).toEqual([]);
});

test('menu Démarrer : une phrase comprise se fait avec Entrée', async ({ page }) => {
  const erreurs = await demarrer(page);
  await page.locator('#start').click();
  const q = page.locator('#q');
  // Un nom de réglage reste une recherche.
  await q.fill('mode nuit');
  await expect(page.locator('#res .row1').first()).toContainText('Mode nuit');
  await expect(page.locator('#res [data-phrase]')).toHaveCount(0);
  await q.fill('volume à 35 %');
  await expect(page.locator('#res .row1').first()).toContainText('Volume à 35 %');
  await q.press('Enter');
  await expect(page.locator('.toast').last()).toContainText('Volume à 35 %');
  expect(await page.evaluate(async () => { const m = '/src/settings/state.ts'; return (await import(m)).S.vol; })).toBe(35);
  await page.locator('#start').click();
  await q.fill('ouvre la calculatrice');
  await expect(page.locator('#res [data-phrase]')).toContainText('Ouvrir Calculatrice');
  await q.press('Enter');
  await expect(fenetre(page, 'Calculatrice')).toBeVisible();
  expect(erreurs).toEqual([]);
});

/** Imite les commandes de l'appli installée : Qwen3 est resté sur le disque après son remplacement par Qwen3.5. */
const modelesInstalles = (page: import('@playwright/test').Page, raison: string | null) => page.evaluate(async r => {
  const m = (id: string, nom: string, taille: number, ram: number, ancien: boolean, present: boolean, recu = 0) => ({ id, nom, avis: ancien ? 'Ancienne version' : 'Rapide, pour la plupart des ordinateurs', taille, ram, ancien, present, recu });
  let modeles = [m('qwen3.5-4b', 'Qwen3.5 4B', 2.7e9, 8, false, true), m('qwen3.5-9b', 'Qwen3.5 9B', 5.7e9, 12, false, false), m('qwen3-4b', 'Qwen3 4B', 2.5e9, 8, true, true), m('qwen3-1.7b', 'Qwen3 1.7B', 1.1e9, 4, true, false, 4e8)];
  const g = window as unknown as Record<string, unknown>; g.effaces = [];
  g.__TAURI_INTERNALS__ = { transformCallback: () => 0, invoke: async (c: string, a: { id: string }) => {
    if (c === 'assistant_etat') return { possible: !r, raison: r, modeles, memoire: 4 * 2 ** 30, libre: 2e10, telecharge: false };
    if (c === 'assistant_cartes') return [];
    if (c === 'assistant_supprimer') { (g.effaces as string[]).push(a.id); modeles = modeles.filter(x => x.id !== a.id || !x.ancien).map(x => (x.id === a.id ? { ...x, present: false, recu: 0 } : x)); }
    return null;
  } };
  const s = '/src/settings/state.ts'; (await import(s)).S.modele = 'qwen3.5-4b';
  const w = '/src/wm/wm.ts'; (await import(w)).openApp('assistant', { modele: true });
}, raison);

test('modèles : un ancien se supprime même dans une petite fenêtre, ou inachevé', async ({ page }) => {
  await page.setViewportSize({ width: 900, height: 480 });
  const erreurs = await demarrer(page);
  await modelesInstalles(page, null);
  const w = fenetre(page, 'Assistant'), suppr = (nom: string) => w.getByRole('button', { name: `Supprimer ${nom}…`, exact: true });
  const effaces = () => page.evaluate(() => (window as unknown as { effaces: string[] }).effaces);
  await expect(w.getByText('Anciennes versions')).toBeAttached();
  // La liste défile, sans pousser la saisie hors de la fenêtre.
  expect(await w.locator('.asst-m').evaluate(m => m.scrollHeight > m.clientHeight && getComputedStyle(m).overflowY === 'auto')).toBe(true);
  await expect(w.getByRole('textbox', { name: 'Votre demande' })).toBeInViewport({ ratio: 1 });
  await suppr('Qwen3 1.7B').click();
  await w.getByRole('button', { name: 'Supprimer', exact: true }).click();
  await expect(suppr('Qwen3 1.7B')).toHaveCount(0);
  await suppr('Qwen3 4B').click();
  await expect(w).toContainText('Supprimer Qwen3 4B ? 2,3 Go seront libérés.');
  expect(await effaces()).toEqual(['qwen3-1.7b']);
  await w.getByRole('button', { name: 'Supprimer', exact: true }).click();
  await expect(w.getByText('Anciennes versions')).toHaveCount(0);
  expect(await effaces()).toEqual(['qwen3-1.7b', 'qwen3-4b']);
  // Le modèle utilisé n'a pas bougé.
  await expect(w.locator('[data-actif="qwen3.5-4b"]')).toBeChecked();
  expect(erreurs).toEqual([]);
});

test('modèles : visibles et supprimables quand le moteur ne marche pas', async ({ page }) => {
  const erreurs = await demarrer(page);
  await modelesInstalles(page, 'Le moteur de l’assistant ne fonctionne pas sur cet ordinateur.');
  const w = fenetre(page, 'Assistant');
  await expect(w.locator('.asst-n')).toContainText('ne fonctionne pas');
  await expect(w.locator('[data-suppr]')).toHaveCount(3);
  await expect(w.locator('[data-tele], [data-actif]')).toHaveCount(0);
  await w.getByRole('button', { name: 'Supprimer Qwen3 4B…', exact: true }).click();
  await w.getByRole('button', { name: 'Supprimer', exact: true }).click();
  await expect(w.locator('[data-suppr]')).toHaveCount(2);
  expect(erreurs).toEqual([]);
});
