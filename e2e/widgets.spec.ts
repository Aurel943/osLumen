import { expect, test } from '@playwright/test';
import { demarrer, fenetre } from './aide';

test('widgets : choisir une ville, météo dans le panneau et la barre des tâches, note rapide gardée', async ({ page }) => {
  // Open-Meteo simulé : aucun appel réseau réel pendant les tests.
  await page.route('https://geocoding-api.open-meteo.com/**', r => r.fulfill({ json: { results: [{ name: 'Lyon', admin1: 'Auvergne-Rhône-Alpes', country: 'France', latitude: 45.75, longitude: 4.85 }] } }));
  await page.route('https://api.open-meteo.com/**', r => r.fulfill({ json: { current: { temperature_2m: 7.6, weather_code: 61 }, daily: { time: ['2026-12-21', '2026-12-22', '2026-12-23', '2026-12-24'], weather_code: [61, 2, 0, 71], temperature_2m_min: [3, 2, 1, -1], temperature_2m_max: [8, 7, 6, 3] } } }));
  const erreurs = await demarrer(page);

  await page.locator('#wdgb').click();
  const p = page.locator('#wdg');
  await expect(p).toBeVisible();
  await p.locator('.wg-ville input').fill('Lyon');
  await p.locator('.wg-ville .pri').click();
  await p.locator('.wg-villes button', { hasText: 'Lyon' }).click();
  await expect(p.locator('.wg-now b')).toHaveText('8°');
  await expect(p.locator('.wg-now')).toContainText('Pluie');
  await expect(p.locator('.wg-jours > div')).toHaveCount(3);
  await expect(page.locator('#wdgb')).toContainText('8°');

  await p.locator('[data-note]').fill('Acheter du pain');
  await page.waitForTimeout(600);
  await page.keyboard.press('Escape');
  await expect(p).toBeHidden();
  await page.keyboard.press('Control+Alt+g');
  await expect(p.locator('[data-note]')).toHaveValue('Acheter du pain');
  expect(erreurs).toEqual([]);
});

test('widgets : l’assistant répond sur place', async ({ page }) => {
  const erreurs = await demarrer(page);
  // Présent d'origine dans la barre des tâches.
  await expect(page.locator('#apps').getByRole('button', { name: /^Assistant/ })).toBeVisible();
  await page.locator('#wdgb').click();
  const p = page.locator('#wdg'), q = p.getByRole('textbox', { name: 'Demander à l’assistant' }), rep = p.locator('.wg-rep');
  // On peut écrire tout de suite.
  await expect(q).toBeFocused();
  await page.keyboard.type('mets la luminosité à la moitié');
  await page.keyboard.press('Enter');
  await expect(p).toBeVisible();
  await expect(rep.locator('.wg-dit')).toHaveText('Luminosité à 50 %.');
  await expect(q).toHaveValue('');
  await rep.getByRole('button', { name: 'Annuler', exact: true }).click();
  await expect(rep.getByRole('button', { name: 'Annulé' })).toBeDisabled();

  await q.fill('combien font 12 fois 8');
  await q.press('Enter');
  await expect(rep.locator('.wg-dit')).toHaveText('= 96');
  await expect(q).toBeFocused();
  // Ouvrir une appli : le panneau s'efface.
  await q.fill('je veux dessiner un peu');
  await q.press('Enter');
  await expect(p).toBeHidden();
  await expect(fenetre(page, 'Dessin')).toBeVisible();

  // Rouvert : les exemples reviennent ; la conversation continue dans l'appli.
  await page.keyboard.press('Control+Alt+g');
  await expect(rep.locator('.wg-ex button')).toHaveCount(3);
  await q.fill('raconte-moi une histoire');
  await p.getByRole('button', { name: 'Demander', exact: true }).click();
  await expect(rep.locator('.wg-dit')).toHaveText('Je ne sais pas faire ça.');
  await rep.getByRole('button', { name: 'Voir ce que l’assistant comprend' }).click();
  await expect(p).toBeHidden();
  await expect(fenetre(page, 'Assistant').locator('.asst-b.moi')).toHaveText(['mets la luminosité à la moitié', 'combien font 12 fois 8', 'raconte-moi une histoire']);
  expect(erreurs).toEqual([]);
});
