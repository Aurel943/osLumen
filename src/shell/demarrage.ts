/** Applis ouvertes avec la session : celles choisies dans Paramètres, et celles de l'ordinateur qui l'ont demandé. */
import { on } from '../core/bus';
import { S, saveS } from '../settings/state';
import { autostartLancer } from '../system/controls';
import { installedApps } from '../system/launcher';
import { W, openApp } from '../wm/wm';
import { estInstallee, existe, ouvrirAppli } from './applis';

export const auDemarrage = (a: string): boolean => S.demarrage.includes(a);
export function setDemarrage(a: string, oui: boolean): void { S.demarrage = oui ? [...S.demarrage.filter(x => x !== a), a] : S.demarrage.filter(x => x !== a); saveS(); }
/** Coupe ou rétablit une appli de l'ordinateur qui s'ouvre d'elle-même avec la session. */
export function setAuto(cle: string, oui: boolean): void { S.autoNon = oui ? S.autoNon.filter(x => x !== cle) : [...new Set([...S.autoNon, cle])]; saveS(); }

export async function ouvrirDemarrage(): Promise<void> {
  // Bureau relancé après un arrêt : les applis sont encore là.
  if (!await autostartLancer(S.autoNon) || !S.demarrage.length) return;
  if (S.demarrage.some(estInstallee)) await installedApps();
  // Celles que la session précédente a déjà rouvertes ne s'ouvrent pas en double.
  const la = new Set(Object.values(W).map(w => w.app));
  for (const a of S.demarrage) if (existe(a) && !la.has(a)) { if (estInstallee(a)) ouvrirAppli(a, true); else openApp(a); }
}
export function initDemarrage(): void { on('session', () => { void ouvrirDemarrage(); }); }
