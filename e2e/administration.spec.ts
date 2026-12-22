import { expect, test } from '@playwright/test';
import { demarrer, fenetre, ouvrir } from './aide';

test('administration (démo) : comptes, dernier administrateur, pare-feu, services, nom', async ({ page }) => {
  const erreurs = await demarrer(page);
  await ouvrir(page, 'Paramètres');
  const w = fenetre(page, 'Paramètres');
  await w.locator('.snav [data-cat=admin]').click();
  const carte = (t: string) => w.locator('.set .card').filter({ hasText: t }).first();
  await expect(w.locator('.admn')).toContainText('Démo');

  // Seul administrateur : ni ses droits ni son compte ne peuvent partir.
  await expect(w.locator('[data-adm=noadmin],[data-adm=del][data-v=demo]')).toHaveCount(0);

  await carte('Ajouter un compte').getByRole('button').click();
  await w.locator('[name=name]').fill('Élodie Petit');
  await expect(w.locator('[name=login]')).toHaveValue('elodie');
  await w.locator('[name=p1]').fill('motdepasse'); await w.locator('[name=p2]').fill('autre-chose');
  await w.locator('[data-admf=add] .pri').click();
  await expect(page.locator('.toast', { hasText: 'différents' })).toBeVisible();
  await w.locator('[name=p2]').fill('motdepasse');
  await w.locator('[data-admf=add] .pri').click();
  await expect(carte('Élodie Petit')).toContainText('elodie · standard');

  await w.locator('[data-adm=admin][data-v=elodie]').click();
  await w.locator('.dlg .pri').click();
  await expect(carte('Élodie Petit')).toContainText('administrateur');
  await expect(w.locator('[data-adm=noadmin]')).toHaveCount(2);

  await w.locator('[data-adm=del][data-v=elodie]').click();
  await w.locator('[data-admf=del] [name=files]').selectOption('effacer');
  await w.locator('[data-admf=del] .danger').click();
  await expect(w.locator('.dlg')).toContainText('définitivement');
  await w.locator('.dlg .pri').click();
  await expect(w.locator('.set')).not.toContainText('Élodie');

  await w.locator('[data-adm=rules]').click();
  await expect(carte('Connexion à distance')).toContainText('22/tcp');
  await w.locator('[name=port]').fill('99999'); await w.locator('[data-admf=port] button').click();
  await expect(page.locator('.toast', { hasText: 'Port refusé' })).toBeVisible();
  await w.locator('[name=port]').fill('6000-6010'); await w.locator('[name=proto]').selectOption('udp'); await w.locator('[data-admf=port] button').click();
  await expect(carte('6000:6010/udp')).toBeVisible();

  await carte('en panne').getByRole('button', { name: 'Redémarrer' }).click();
  await expect(carte('Aucun service en panne')).toBeVisible();

  await w.locator('[name=host]').fill('salon'); await w.locator('[data-admf=host] button').click();
  await expect(page.locator('.toast', { hasText: 'renommé' })).toBeVisible();

  // La recherche trouve aussi ces réglages.
  await w.locator('.sq').fill('pare-feu');
  await expect(carte('Pare-feu')).toBeVisible();
  expect(erreurs).toEqual([]);
});
