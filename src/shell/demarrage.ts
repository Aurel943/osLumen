/** Applis ouvertes avec la session : celles choisies dans Paramètres, et celles de l'ordinateur qui l'ont demandé. */
import { on } from '../core/bus';
import { S, saveS } from '../settings/state';
import { autostartLancer } from '../system/controls';
import { installedApps } from '../system/launcher';
import { EXT, extToDesk } from '../system/extwin';
import { noter } from '../core/historique';
import { store } from '../core/store';
import { W, deskCount, openApp } from '../wm/wm';
import { appliDe, estInstallee, existe, nomAppli, ouvrirAppli } from './applis';

export const auDemarrage = (a: string): boolean => S.demarrage.includes(a);
export function setDemarrage(a: string, oui: boolean): void { S.demarrage = oui ? [...S.demarrage.filter(x => x !== a), a] : S.demarrage.filter(x => x !== a); saveS(); }
/** Coupe ou rétablit une appli de l'ordinateur qui s'ouvre d'elle-même avec la session. */
export function setAuto(cle: string, oui: boolean): void { S.autoNon = oui ? S.autoNon.filter(x => x !== cle) : [...new Set([...S.autoNon, cle])]; saveS(); }

export async function ouvrirDemarrage(): Promise<void> {
  // Bureau relancé après un arrêt : les applis sont encore là.
  const debut = await autostartLancer(S.autoNon); suivi = true;
  if (!debut) return;
  const avant = S.restore ? store.get<Ouverte[]>(CLE, []) : [];
  if (avant.length || S.demarrage.some(estInstallee)) await installedApps();
  // Applis de l'ordinateur ouvertes à la fin de la dernière session : chacune revient dans son espace.
  for (const o of Array.isArray(avant) ? avant.filter(x => existe(x.app)) : []) { attendues.push(o); ouvrirAppli(o.app, true); }
  setTimeout(() => { attendues = []; }, 90_000);
  // Celles que la session précédente a déjà rouvertes ne s'ouvrent pas en double.
  const la = new Set([...Object.values(W).map(w => w.app), ...attendues.map(o => o.app)]);
  for (const a of S.demarrage) if (existe(a) && !la.has(a)) { if (estInstallee(a)) ouvrirAppli(a, true); else openApp(a); }
}

// ---------------------------------------------------------------- applis de l'ordinateur, d'une session à l'autre

interface Ouverte { app: string; desk: number }
const CLE = 'sessionx';
let attendues: Ouverte[] = [], suivi = false, garde = 0, connues = new Set<string>();
const vues = new Set<number>();
/** Une ligne par appli ouverte, avec le bureau de sa première fenêtre. */
export function ouvertes(l: { app: string | null; desk: number }[]): Ouverte[] {
  const o = new Map<string, number>();
  for (const w of l) if (w.app && !o.has(w.app)) o.set(w.app, Math.max(0, w.desk));
  return [...o].map(([app, desk]) => ({ app, desk }));
}
function suivre(): void {
  for (const w of EXT) {
    if (vues.has(w.id)) continue;
    vues.add(w.id);
    const i = attendues.findIndex(o => o.app === appliDe(w)); if (i < 0) continue;
    const [o] = attendues.splice(i, 1);
    if (w.desk >= 0 && w.desk !== o.desk && o.desk < deskCount()) extToDesk(w, o.desk);
  }
  if (!suivi) return;
  const l = ouvertes(EXT.map(w => ({ app: appliDe(w), desk: w.desk })));
  // Fermée depuis un moment : la session n'est pas en train de se terminer, où tout se ferme d'un coup.
  clearTimeout(garde); garde = window.setTimeout(() => {
    if (!attendues.length) store.set(CLE, l);
    for (const a of connues) if (!l.some(o => o.app === a) && existe(a)) noter('fenetre', `« ${nomAppli(a)} » fermé`, () => ouvrirAppli(a, true));
    connues = new Set(l.map(o => o.app));
  }, 4000);
}
export function initDemarrage(): void { on('session', () => { void ouvrirDemarrage(); }); on('ext:change', suivre); }
