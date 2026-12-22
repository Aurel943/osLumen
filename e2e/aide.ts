import { expect, type Page } from '@playwright/test';

/** Attend la fin du démarrage : les icônes du bureau sont dessinées en dernier. */
export const pret = (page: Page): Promise<void> => expect(page.locator('#icons .di').first()).toBeAttached();

/** Ouvre Lumen OS et passe l'écran de verrouillage ; échoue à la fin du test si une erreur n'a pas été rattrapée. */
export async function demarrer(page: Page): Promise<string[]> {
  const erreurs: string[] = [];
  page.on('pageerror', e => erreurs.push(e.message));
  await page.goto('/');
  await pret(page);
  await expect(page.locator('#lock')).toBeVisible();
  await page.locator('#lock').click();
  await expect(page.locator('#lock')).toHaveClass(/up/);
  return erreurs;
}

/** Ouvre une appli par la recherche du menu Démarrer. */
export async function ouvrir(page: Page, nom: string): Promise<void> {
  await page.locator('#start').click();
  await page.locator('#q').fill(nom);
  await page.locator('#q').press('Enter');
}

/** Fenêtre active dont le titre contient ce texte. */
export const fenetre = (page: Page, titre: string | RegExp) => page.locator('.win:not(.closing)').filter({ has: page.locator('.tt', { hasText: titre }) });
