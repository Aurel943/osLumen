import { expect, test } from '@playwright/test';
import { demarrer, fenetre, ouvrir } from './aide';

// Fausse caméra et faux micro de Chromium (un bip par seconde), accès accordé sans question.
test.use({ launchOptions: { args: ['--use-fake-device-for-media-stream', '--use-fake-ui-for-media-stream', '--autoplay-policy=no-user-gesture-required'] } });

test('tester mon ordinateur : son, micro, caméra et rapport', async ({ page }) => {
  const erreurs = await demarrer(page);
  await ouvrir(page, 'tester mon ordinateur');
  const w = fenetre(page, 'Tester mon ordinateur'), li = (id: string) => w.locator(`[data-l=${id}]`);
  await expect(w.locator('.note')).toContainText('sans l’installer');
  await expect(li('ecran')).toHaveAttribute('data-e', 'ok');
  // Un site ne sait rien du Wi-Fi ni de la veille : il n'invente pas de résultat.
  await expect(li('wifi')).toHaveCount(0);
  await expect(li('veille')).toHaveCount(0);

  await li('son').locator('[data-t]').click();
  await expect(li('micro').locator('[data-t]')).toBeDisabled();
  await li('son').locator('[data-c=ok]').click();
  await expect(li('son')).toHaveAttribute('data-e', 'ok');

  await li('micro').locator('[data-t]').click();
  await expect(li('micro').locator('.tp-v')).toBeVisible();
  await expect(li('micro')).toHaveAttribute('data-e', /ok|avt/, { timeout: 20_000 });

  await li('camera').locator('[data-t]').click();
  await expect(li('camera').locator('video')).toBeVisible();
  // Arrêter en route éteint la caméra et ne note rien.
  await li('camera').locator('[data-t]').click();
  await expect(li('camera')).toHaveAttribute('data-e', 'faire');
  await li('camera').locator('[data-t]').click();
  await li('camera').locator('[data-c=noir]').click();
  await expect(li('camera')).toHaveAttribute('data-e', 'avt');
  await expect(w.locator('header h2')).toContainText('à regarder');

  await w.locator('textarea').fill('Le <b>ventilateur</b> souffle');
  await w.locator('summary').click();
  await expect(w.locator('pre')).toContainText('[À VOIR] Caméra : Image noire');
  await expect(w.locator('pre')).toContainText('Remarques : Le <b>ventilateur</b> souffle');
  await w.locator('[data-qr]').click();
  await expect(w.locator('.tp-q svg')).toBeVisible();
  await w.locator('[data-sv]').click();
  await page.locator('.dlg .pri').click();
  await expect(page.locator('.toast', { hasText: 'Rapport enregistré' })).toBeVisible();

  // Les résultats restent après une fermeture.
  await w.locator('.b-x').click();
  await expect(w).toHaveCount(0);
  await ouvrir(page, 'tester mon ordinateur');
  await expect(li('son')).toHaveAttribute('data-e', 'ok');
  await expect(w.locator('textarea')).toHaveValue('Le <b>ventilateur</b> souffle');
  expect(erreurs).toEqual([]);
});

test('fermer la fenêtre pendant l’essai éteint la caméra', async ({ page }) => {
  const erreurs = await demarrer(page);
  await page.evaluate(() => {
    const vrai = navigator.mediaDevices.getUserMedia.bind(navigator.mediaDevices), p = window as unknown as { pistes: MediaStreamTrack[] };
    p.pistes = [];
    navigator.mediaDevices.getUserMedia = async c => { const f = await vrai(c); p.pistes.push(...f.getTracks()); return f; };
  });
  await ouvrir(page, 'tester mon ordinateur');
  const w = fenetre(page, 'Tester mon ordinateur');
  await w.locator('[data-t=camera]').click();
  await expect(w.locator('video')).toBeVisible();
  await page.evaluate(async () => { const m = '/src/wm/wm.ts'; const x = await import(m); x.close(x.getActive()); });
  await expect.poll(() => page.evaluate(() => (window as unknown as { pistes: MediaStreamTrack[] }).pistes.map(t => t.readyState))).toEqual(['ended']);
  expect(erreurs).toEqual([]);
});
