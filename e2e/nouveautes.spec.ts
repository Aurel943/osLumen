import { expect, test } from '@playwright/test';
import { demarrer, fenetre, ouvrir } from './aide';

test('accueil : du premier au dernier réglage, et rien ne reste ouvert', async ({ page }) => {
  const erreurs = await demarrer(page);
  // Sur le site, l'assistant ne s'impose jamais.
  await expect(page.locator('#welcome')).toHaveCount(0);
  await ouvrir(page, 'Paramètres');
  await page.locator('.snav [data-cat=systeme]').click();
  await page.locator('[data-accueil]').click();
  const w = page.locator('#welcome'), suite = w.locator('footer .pri');
  await expect(w.locator('h1')).toBeFocused();
  await suite.click();
  await expect(w).toContainText('Connecté à Internet');
  await suite.click();
  await w.locator('[data-a=theme][data-v=dark]').click();
  await expect(page.locator('body')).toHaveAttribute('data-mode', 'dark');
  await w.locator('[data-a=wall]').nth(1).click();
  await expect(w.locator('[data-a=wall]').nth(1)).toHaveAttribute('aria-pressed', 'true');
  await suite.click();
  await w.locator('[data-a=fix][data-v=auto]').click();
  await expect(w.locator('[data-a=fix]')).toHaveCount(0);
  await suite.click();
  await w.locator('[name=every]').selectOption('week');
  await suite.click();
  // Tab ne sort pas de l'assistant.
  for (let i = 0; i < 4; i++) { await page.keyboard.press('Tab'); expect(await page.evaluate(() => !!document.activeElement?.closest('#welcome'))).toBe(true); }
  await w.getByRole('button', { name: 'Commencer' }).click();
  await expect(w).toHaveCount(0);
  await page.locator('.snav [data-cat=donnees]').click();
  await expect(page.locator('body')).toHaveAttribute('data-mode', 'dark');
  expect(erreurs).toEqual([]);
});

test('retour en arrière (démo) : copier, restaurer, supprimer, toujours avec confirmation', async ({ page }) => {
  const erreurs = await demarrer(page);
  await ouvrir(page, 'Paramètres');
  const w = fenetre(page, 'Paramètres'), copies = w.locator('[data-rbk=restaurer]');
  await w.locator('.snav [data-cat=maj]').click();
  await expect(copies).toHaveCount(2);
  await w.locator('[data-rbk=creer]').click();
  await expect(copies).toHaveCount(3);
  await w.locator('[data-rbk=supprimer]').last().click();
  await expect(w.locator('.dlg')).toContainText('corbeille');
  await w.locator('.dlg button:not(.pri)').click();
  await expect(copies).toHaveCount(3);
  await w.locator('[data-rbk=supprimer]').last().click();
  await w.locator('.dlg .pri').click();
  await expect(copies).toHaveCount(2);
  await copies.first().click();
  await expect(w.locator('.dlg')).toContainText('vos fichiers personnels ne changent pas');
  await w.locator('.dlg .pri').click();
  await expect(w.locator('.dlg')).toContainText('Redémarrer maintenant');
  expect(erreurs).toEqual([]);
});

test('sur le site, partages, numérisation et VPN expliquent ce qui manque', async ({ page }) => {
  const erreurs = await demarrer(page);
  for (const [cherche, titre] of [['nas', 'Partages réseau'], ['scanner', 'Numérisation']]) {
    await ouvrir(page, cherche);
    await expect(fenetre(page, titre)).toContainText('Lumen OS installé');
  }
  await ouvrir(page, 'Paramètres');
  await fenetre(page, 'Paramètres').locator('.snav [data-cat=reseau]').click();
  await expect(fenetre(page, 'Paramètres')).toContainText('WireGuard');
  expect(erreurs).toEqual([]);
});

test('mots de passe (démo) : ajouter, inventer, afficher, supprimer', async ({ page }) => {
  const erreurs = await demarrer(page);
  await ouvrir(page, 'Mots de passe');
  const w = fenetre(page, 'Mots de passe');
  await expect(w).toContainText('Démo');
  await expect(w.locator('li')).toHaveCount(3);
  await expect(w).toContainText('Utilisé sur plusieurs');
  await w.locator('[data-a=add]').click();
  await w.locator('[name=site]').fill('https://www.nouveau.example/connexion');
  await w.locator('[name=user]').fill('ada');
  await w.locator('[data-a=gen]').click();
  const invente = await w.locator('[name=password]').inputValue();
  expect(invente.length).toBeGreaterThanOrEqual(16);
  await w.getByRole('button', { name: 'Enregistrer' }).click();
  const l = w.locator('li', { hasText: 'nouveau.example' });
  await expect(l).toContainText('ada');
  await expect(w).not.toContainText(invente);
  await l.locator('[data-a=show]').click();
  await expect(l).toContainText(invente);
  await l.locator('[data-a=del]').click();
  await w.locator('.dlg .pri').click();
  await expect(w.locator('li')).toHaveCount(3);
  expect(erreurs).toEqual([]);
});

test('recherche : un mot écrit dans un document le fait trouver, et l’ouvre', async ({ page }) => {
  const erreurs = await demarrer(page);
  await page.locator('#start').click();
  await page.locator('#q').fill('morpion');
  const m = page.locator('#mdocs');
  await expect(m).toContainText('Mémo.txt');
  await expect(m.locator('mark')).toHaveText('morpion');
  await m.getByText('Mémo.txt').click();
  await expect(fenetre(page, 'Mémo.txt').locator('textarea')).toHaveValue(/battre l'ordinateur au morpion/);
  // Réglage coupé : plus rien.
  await ouvrir(page, 'Paramètres');
  await page.locator('.snav input').fill('Chercher dans les documents');
  await page.locator('[data-tg=contenu]').click();
  await page.locator('#start').click();
  await page.locator('#q').fill('morpion');
  await expect(page.locator('#mres')).toContainText('Morpion');
  await expect(m).toBeHidden();
  expect(erreurs).toEqual([]);
});

test('enregistrement de l’écran : témoin dans la barre, arrêt, vidéo rangée et lisible', async ({ page }) => {
  // Partage d'écran simulé : une image qui bouge (la fenêtre de choix du navigateur ne se pilote pas).
  await page.addInitScript(() => {
    navigator.mediaDevices.getDisplayMedia = async () => {
      const c = document.createElement('canvas'), x = c.getContext('2d')!; c.width = 320; c.height = 200;
      setInterval(() => { x.fillStyle = `hsl(${Date.now() / 10 % 360} 80% 50%)`; x.fillRect(0, 0, 320, 200); }, 40);
      return c.captureStream(25);
    };
  });
  const erreurs = await demarrer(page), rec = page.locator('#rec');
  await expect(rec).toBeHidden();
  await ouvrir(page, 'Capture');
  const w = fenetre(page, 'Capture');
  await w.getByRole('button', { name: 'Enregistrer une vidéo' }).click();
  await expect(rec).toBeVisible();
  await expect(rec).toHaveText('0:02');
  await rec.click();
  await expect(rec).toBeHidden();
  const t = page.locator('.toast', { hasText: 'Vidéo enregistrée' });
  await t.click();
  const v = page.locator('.win video');
  await expect(v).toBeVisible();
  await expect.poll(() => v.evaluate((e: HTMLVideoElement) => e.videoWidth)).toBe(320);
  // Le raccourci lance et arrête aussi.
  await page.keyboard.press('Control+Alt+r');
  await expect(rec).toBeVisible();
  await page.waitForTimeout(600);
  await page.keyboard.press('Control+Alt+r');
  await expect(rec).toBeHidden();
  expect(erreurs).toEqual([]);
});
