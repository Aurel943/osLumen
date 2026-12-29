import { expect, test, type Page } from '@playwright/test';
import { demarrer, fenetre } from './aide';

/** Noms et textes venus d'ailleurs (fichiers, notifications, presse-papiers, agenda) : toujours affichés tels quels, jamais lus comme du HTML. */

const B = '<b class=piege>x</b>"\'><i class=piege>';
/** Éléments créés par un texte piégé. */
const pieges = (page: Page) => page.locator('.piege');

test('un nom de fichier piégé reste un nom, dans toutes les applis', async ({ page }) => {
  await page.addInitScript(b => {
    const image = 'data:image/png;base64,iVBORw0KGgoAAAANSUhEUgAAAAEAAAABCAYAAAAfFcSJAAAADUlEQVR42mNk+M9QDwADhgGAWjR9awAAAABJRU5ErkJggg==';
    const contenu = () => ({ [`${b}d`]: { t: 'dir', c: {} }, [`${b}.txt`]: { t: 'txt', c: b }, [`${b}.png`]: { t: 'img', c: image }, [`${b}.pdf`]: { t: 'bin', c: '' }, [`${b}.mp3`]: { t: 'bin', c: '' }, [`${b}.zip`]: { t: 'bin', c: '' } });
    localStorage.setItem('lumen.fs', JSON.stringify({ t: 'dir', c: Object.fromEntries(['Bureau', 'Documents', 'Images', 'Musique', 'Téléchargements'].map(d => [d, { t: 'dir', c: contenu() }])) }));
  }, B);
  const erreurs = await demarrer(page);
  await expect(page.locator('#icons')).toContainText(B);
  const ouvrirAppli = (id: string, arg?: unknown) => page.evaluate(async ([i, a]) => { (await import('/src/wm/wm.ts' as string)).openApp(i, a); }, [id, arg] as const);
  await ouvrirAppli('files', ['Documents']);
  await expect(fenetre(page, 'Documents').locator('.fi').first()).toBeVisible();
  for (const [id, f] of [['notes', '.txt'], ['viewer', '.png'], ['paint', '.png'], ['media', '.mp3'], ['pdf', '.pdf'], ['versions', '.txt'], ['photos', ''], ['files', 'd']]) await ouvrirAppli(id, f ? [f === '.png' ? 'Images' : 'Documents', B + f] : undefined);
  await page.waitForTimeout(800);
  // Suppression, corbeille, favoris, propriétés, menu contextuel et recherche.
  await page.evaluate(async b => {
    const f = (await import('/src/fs/index.ts' as string)).fs();
    await f.remove(['Documents', `${b}.zip`]);
    await (await import('/src/apps/proprietes.ts' as string)).proprietes(document.querySelector('.win'), [['Documents', `${b}.txt`]]);
  }, B);
  await expect(page.locator('.dlg').first()).toContainText('class=piege');
  await ouvrirAppli('trash');
  await page.locator('#start').click();
  await page.locator('#q').fill('class=piege');
  await page.waitForTimeout(800);
  expect(await pieges(page).count()).toBe(0);
  expect(erreurs).toEqual([]);
});

test('une notification, un texte copié, un événement ou un espace piégés restent du texte', async ({ page }) => {
  const erreurs = await demarrer(page);
  await page.evaluate(async b => {
    (await import('/src/shell/toast.ts' as string)).annonce(b, b, b);
    const w = await import('/src/wm/wm.ts' as string);
    const s = await import('/src/core/store.ts' as string);
    s.store.set('clip', [{ t: b, at: Date.now() }, b]);
    w.openApp('calendar'); w.openApp('clock'); w.openApp('assistant'); w.openApp('monitor');
  }, B);
  await expect(page.locator('#toasts')).toContainText(B);
  await page.keyboard.press('Control+Alt+v');
  await expect(page.getByText(B).last()).toBeVisible();
  expect(await pieges(page).count()).toBe(0);
  expect(erreurs).toEqual([]);
});
