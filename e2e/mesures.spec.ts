import { expect, test, type CDPSession, type Locator, type Page } from '@playwright/test';
import { demarrer, fenetre, ouvrir } from './aide';

/**
 * Mesure de la fluidité, sur le site construit : menu Démarrer, déplacement d'une fenêtre, dossier de 2 000 fichiers.
 * Aucune durée ne fait échouer le test : elle dépend de la machine et de ce qui tourne à côté. Seuls sont vérifiés le
 * résultat de chaque geste et, pour le déplacement, ce qui le rend fluide et se compte sans chronomètre.
 * `npm run mesures` mesure seul, sans autre scénario à côté ; LUMEN_FREIN=4 imite un processeur quatre fois plus lent.
 */
const NB = 2000, ESSAIS = 5, FREIN = Number(process.env.LUMEN_FREIN) || 1;

/** Une mesure, en millisecondes. */
interface Mesure {
  /** De l'événement (clic, touche) à l'image qui montre le résultat ; null pour un geste continu. */
  delai: number | null;
  /** Plus long écart entre deux images, et part des images en retard (plus d'une image et demie à 60 Hz). */
  pire: number; retard: number;
  /** Fil principal pendant le geste : tout son travail, dont le calcul des styles et la mise en page. */
  travail: number; style: number; page: number;
}
interface Releve { delai: number | null; ecarts: number[] }
interface Sonde { lancer(evenement: string | null, pret: string | null): Promise<void>; finir(): Promise<Releve> }

/** Sonde posée dans la page : relève chaque image, et le moment où `pret` (un sélecteur) apparaît à l'écran. */
function poserSonde(): void {
  let finir: Sonde['finir'];
  const sonde: Sonde = {
    lancer(evenement, pret) {
      const v: Releve = { delai: null, ecarts: [] };
      let debut = 0, avant = 0, actif = true, vu = false, montre = () => {};
      const affiche = pret ? new Promise<void>(ok => { montre = ok; }) : Promise.resolve();
      if (evenement) addEventListener(evenement, e => { debut = e.timeStamp; }, { capture: true, once: true });
      const image = (t: number) => {
        if (!actif) return;
        if (avant) v.ecarts.push(t - avant);
        avant = t;
        if (pret && debut && !vu && document.querySelector(pret)) {
          vu = true;
          // Le message passe après le dessin de cette image.
          const c = new MessageChannel(); c.port1.onmessage = () => { v.delai = performance.now() - debut; montre(); }; c.port2.postMessage(0);
        }
        requestAnimationFrame(image);
      };
      finir = async () => {
        await affiche;
        // L'écart dû à un blocage n'apparaît qu'aux images suivantes.
        for (let i = 0; i < 2; i++) await new Promise(ok => requestAnimationFrame(ok));
        actif = false; return v;
      };
      // Le geste part après une première image, sinon un blocage immédiat ne serait pas compté.
      return new Promise(ok => requestAnimationFrame(t => { image(t); setTimeout(ok); }));
    },
    finir: () => finir()
  };
  (window as unknown as { sonde: Sonde }).sonde = sonde;
}

/** Mesure `geste`. Avec `evenement` et `pret` : le délai entre les deux. `suite` : durée encore observée (animation). */
async function mesurer(page: Page, cdp: CDPSession, geste: () => Promise<void>, o: { evenement?: string; pret?: string; suite?: number } = {}): Promise<Mesure> {
  const compteurs = async () => Object.fromEntries((await cdp.send('Performance.getMetrics')).metrics.map(m => [m.name, m.value]));
  await page.evaluate(([e, p]) => (window as unknown as { sonde: Sonde }).sonde.lancer(e, p), [o.evenement ?? null, o.pret ?? null] as const);
  const a = await compteurs();
  await geste();
  if (o.suite) await page.waitForTimeout(o.suite);
  const { delai, ecarts } = await page.evaluate(() => (window as unknown as { sonde: Sonde }).sonde.finir());
  const b = await compteurs(), ms = (k: string) => (b[k] - a[k]) * 1000;
  return { delai, pire: Math.max(0, ...ecarts), retard: ecarts.filter(e => e > 25).length / Math.max(1, ecarts.length), travail: ms('TaskDuration'), style: ms('RecalcStyleDuration'), page: ms('LayoutDuration') };
}

const centre = async (l: Locator): Promise<[number, number]> => { const b = (await l.boundingBox())!; return [b.x + b.width / 2, b.y + b.height / 2]; };
/** Attend la fin des animations d'un élément. */
const repos = (l: Locator): Promise<void> => l.evaluate(e => Promise.all(e.getAnimations().map(x => x.finished)).then(() => {}));
const mediane = (l: number[]) => [...l].sort((a, b) => a - b)[Math.floor(l.length / 2)];
/** Affiche la médiane des essais et la joint au rapport. */
async function rapporter(nom: string, l: Mesure[]): Promise<void> {
  const m = (k: keyof Mesure) => mediane(l.map(x => x[k] ?? 0)), n = (x: number) => `${Math.round(x)} ms`;
  const texte = [l[0].delai === null ? '' : `affiché en ${n(m('delai'))} (au pire ${n(Math.max(...l.map(x => x.delai ?? 0)))})`, `plus longue image ${n(m('pire'))}`, `images en retard ${Math.round(m('retard') * 100)} %`, `travail ${n(m('travail'))}`, `dont styles ${n(m('style'))}`, `mise en page ${n(m('page'))}`].filter(Boolean).join(' · ');
  console.log(`[fluidité${FREIN > 1 ? `, processeur ÷ ${FREIN}` : ''}] ${nom} : ${texte}`);
  test.info().annotations.push({ type: 'fluidité', description: `${nom} : ${texte}` });
  await test.info().attach(nom, { body: JSON.stringify(l, null, 1), contentType: 'application/json' });
}

/** Range NB fichiers dans Documents › Beaucoup, directement dans le stockage du site, puis recharge. */
async function remplir(page: Page): Promise<void> {
  await page.evaluate(nb => new Promise<void>((ok, ko) => {
    const r = indexedDB.open('lumen');
    r.onerror = () => ko(r.error);
    r.onsuccess = () => {
      const t = r.result.transaction('arbre', 'readwrite'), o = t.objectStore('arbre'), g = o.get('racine');
      g.onsuccess = () => {
        const c: Record<string, unknown> = {}, ext = ['txt', 'pdf', 'zip', 'mp3', 'md'];
        for (let i = 1; i <= nb; i++) c[`Fichier ${i}.${ext[i % ext.length]}`] = { t: 'txt', c: `Contenu ${i}`, m: 1_760_000_000_000 + i * 60_000 };
        g.result.c.Documents.c.Beaucoup = { t: 'dir', c };
        o.put(g.result, 'racine');
      };
      t.oncomplete = () => { r.result.close(); ok(); }; t.onerror = () => ko(t.error);
    };
  }), NB);
  await page.reload();
}

/** Prêt à mesurer : Lumen ouvert et déverrouillé, sonde posée, processeur freiné si demandé. */
async function preparer(page: Page, plein = false): Promise<{ cdp: CDPSession; erreurs: string[] }> {
  await page.addInitScript(poserSonde);
  if (plein) { await demarrer(page); await remplir(page); }
  const erreurs = await demarrer(page), cdp = await page.context().newCDPSession(page);
  await cdp.send('Performance.enable');
  await repos(page.locator('#lock'));
  if (FREIN > 1) await cdp.send('Emulation.setCPUThrottlingRate', { rate: FREIN });
  return { cdp, erreurs };
}

// Un seul à la fois, sans service worker : les mesures ne se gênent pas entre elles.
test.describe.configure({ mode: 'default', timeout: 120_000 });
test.use({ serviceWorkers: 'block' });

test('fluidité : ouvrir le menu Démarrer', async ({ page }) => {
  const { cdp, erreurs } = await preparer(page), l: Mesure[] = [], bouton = await centre(page.locator('#start'));
  for (let i = 0; i < ESSAIS; i++) {
    l.push(await mesurer(page, cdp, () => page.mouse.click(...bouton), { evenement: 'click', pret: '#menu:not([hidden]) #pins .pin', suite: 300 }));
    await expect(page.locator('#menu')).toBeVisible();
    await page.keyboard.press('Escape');
    await expect(page.locator('#menu')).toBeHidden();
  }
  await rapporter('menu Démarrer', l);
  expect(erreurs).toEqual([]);
});

/** Promène la fenêtre par sa barre de titre et la ramène où elle était ; renvoie les mesures. */
async function promener(page: Page, cdp: CDPSession, w: Locator): Promise<Mesure[]> {
  const l: Mesure[] = [];
  await repos(w);
  for (let i = 0; i < ESSAIS; i++) {
    const a = (await w.boundingBox())!, x = a.x + 150, y = a.y + 18, gauche = await w.evaluate(e => (e as HTMLElement).style.left);
    await page.mouse.move(x, y); await page.mouse.down(); await page.mouse.move(x + 10, y + 6);
    l.push(await mesurer(page, cdp, async () => {
      await page.mouse.move(x + 160, y + 70, { steps: 30 }); await page.mouse.move(x - 60, y + 30, { steps: 30 });
    }));
    // Ce qui rend le geste fluide : la fenêtre glisse par transformation, sa place n'est écrite qu'au relâchement.
    expect(await w.evaluate(e => [(e as HTMLElement).style.left, /translate3d/.test((e as HTMLElement).style.transform)])).toEqual([gauche, true]);
    await page.mouse.move(x + 40, y + 20); await page.mouse.up();
    await expect.poll(async () => Math.round((await w.boundingBox())!.x)).toBe(Math.round(a.x) + 40);
    await page.mouse.move(x + 40, y + 20); await page.mouse.down(); await page.mouse.move(x, y, { steps: 3 }); await page.mouse.up();
  }
  return l;
}

test('fluidité : déplacer une fenêtre', async ({ page }) => {
  const { cdp, erreurs } = await preparer(page);
  await ouvrir(page, 'Bloc-notes');
  const w = fenetre(page, 'Bloc-notes');
  await expect(w).toBeVisible();
  await rapporter('déplacer une fenêtre', await promener(page, cdp, w));
  expect(erreurs).toEqual([]);
});

test('fluidité : dossier de 2 000 fichiers', async ({ page }) => {
  const { cdp, erreurs } = await preparer(page, true);
  await ouvrir(page, 'Fichiers');
  const w = page.locator('.win').first(), dossier = w.locator('.fi[data-n=Beaucoup]'), premier = '.fi[data-n="Fichier 1.pdf"]';
  await expect(dossier).toBeVisible();
  const l: Mesure[] = [];
  for (let i = 0; i < ESSAIS; i++) {
    const c = await centre(dossier);
    l.push(await mesurer(page, cdp, () => page.mouse.dblclick(...c), { evenement: 'dblclick', pret: premier, suite: 100 }));
    await expect(w.locator('.fstat')).toHaveText(`${NB} éléments`);
    // Ce qui rend l'ouverture rapide et se compte sans chronomètre : seuls les éléments proches de l'écran existent.
    expect(await w.locator('.fi').count()).toBeLessThan(300);
    if (i < ESSAIS - 1) { await page.keyboard.press('Alt+ArrowLeft'); await expect(dossier).toBeVisible(); }
  }
  await rapporter('ouvrir un dossier de 2 000 fichiers', l);

  // Une fois ouvert : choisir un fichier, passer au suivant, défiler, déplacer la fenêtre.
  const clic: Mesure[] = [], fleche: Mesure[] = [], defile: Mesure[] = [], c = await centre(w.locator(premier));
  for (let i = 0; i < ESSAIS; i++) {
    clic.push(await mesurer(page, cdp, () => page.mouse.click(...c), { evenement: 'click', pret: `${premier}.on` }));
    fleche.push(await mesurer(page, cdp, () => page.keyboard.press('ArrowRight'), { evenement: 'keydown', pret: '.fi.on[data-n="Fichier 2.zip"]' }));
    await page.mouse.move(...c);
    defile.push(await mesurer(page, cdp, async () => { for (let k = 0; k < 20; k++) { await page.mouse.wheel(0, 300); await page.waitForTimeout(16); } }, { suite: 200 }));
    await expect.poll(() => w.locator('.fgrid').evaluate(e => e.scrollTop)).toBeGreaterThan(1000);
    await w.locator('.fgrid').evaluate(e => { e.scrollTop = 0; });
    await page.keyboard.press('Escape');
    await expect(w.locator('.fi.on')).toHaveCount(0);
  }
  await rapporter('choisir un fichier parmi 2 000', clic);
  await rapporter('passer au fichier suivant (flèche)', fleche);
  await rapporter('défiler dans les 2 000 fichiers', defile);
  await rapporter('déplacer la fenêtre des 2 000 fichiers', await promener(page, cdp, w));
  expect(erreurs).toEqual([]);
});
