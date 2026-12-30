import { expect, test } from '@playwright/test';
import { demarrer } from './aide';

/** Lumen reste ouvert des heures : une fenêtre fermée ne doit rien laisser derrière elle (éléments, écouteurs, abonnements). */
test('ouvrir et fermer chaque appli, encore et encore, ne laisse rien en mémoire', async ({ page }) => {
  test.setTimeout(90_000);
  const erreurs = await demarrer(page), cdp = await page.context().newCDPSession(page);
  await cdp.send('Performance.enable');
  const compter = async (): Promise<[number, number]> => {
    for (let i = 0; i < 2; i++) await cdp.send('HeapProfiler.collectGarbage');
    const m = new Map((await cdp.send('Performance.getMetrics')).metrics.map(x => [x.name, x.value]));
    return [m.get('Nodes')!, m.get('JSEventListeners')!];
  };
  const cycle = (appli: string, n: number): Promise<void> => page.evaluate(async ([appli, n]) => {
    const { openApp, close } = await import('/src/wm/wm.ts' as string);
    const pause = (ms: number) => new Promise(r => setTimeout(r, ms));
    for (let i = 0; i < n; i++) { const w = openApp(appli); await pause(60); if (w) close(w); }
    // Sortie animée, et ce que l'appli avait lancé en s'ouvrant.
    await pause(450);
  }, [appli, n] as const);
  // Navigateur : une fenêtre du système. Téléphone et Caméra : vrais appareils.
  const applis = await page.evaluate(async () => Object.keys((await import('/src/apps/registry.ts' as string)).APPS).filter(a => !['web', 'telephone', 'camera'].includes(a)));
  expect(applis.length).toBeGreaterThan(20);
  const N = 4, restes: string[] = [];
  for (const a of applis) {
    // Les premières fois, l'appli charge ce qu'elle garde pour de bon.
    await cycle(a, 2);
    const [n0, e0] = await compter(); await cycle(a, N); const [n1, e1] = await compter();
    // Une fenêtre oubliée compte des dizaines d'éléments, à chaque ouverture.
    if (n1 - n0 > 8 * N || e1 - e0 >= N) restes.push(`${a} : ${n1 - n0} éléments, ${e1 - e0} écouteurs`);
  }
  expect(restes).toEqual([]);
  expect(erreurs).toEqual([]);
});
