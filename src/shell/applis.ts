/**
 * Une appli, quelle que soit son origine : celles de Lumen (« notes ») et celles installées sur l'ordinateur
 * (« x:firefox »). La barre des tâches, le bureau et le menu Démarrer passent par ici pour les traiter pareil.
 */
import { emit, on } from '../core/bus';
import { esc } from '../core/dom';
import { store } from '../core/store';
import { errText } from '../system/controls';
import { EXT, type ExtWin } from '../system/extwin';
import { appliDeClasse, appliInstallee, forgetInstalled, iconeInstallee, launchInstalled, letterIco } from '../system/launcher';
import { getApps, ico, openApp } from '../wm/wm';
import { toast } from './toast';

const cle = (a: string): string => a.slice(2);
export const estInstallee = (a: string): boolean => a.startsWith('x:');
/** Faux pour une appli désinstallée, ou tant que la liste de l'ordinateur n'est pas lue. */
export const existe = (a: string): boolean => estInstallee(a) ? !!appliInstallee(cle(a)) : !!getApps()[a];
export const nomAppli = (a: string): string => (estInstallee(a) ? appliInstallee(cle(a))?.name : getApps()[a]?.n) ?? '';

const image = (url: string, s: number): string => `<span class="ico ext" style="width:${s}px;height:${s}px"><img src="${esc(url)}" alt="" draggable="false"></span>`;
/** Icône ; `secours` : image d'une de ses fenêtres, quand l'appli n'en a pas d'autre. */
export function icoAppli(a: string, s: number, secours?: string | null): string {
  if (!estInstallee(a)) return ico(a, s);
  const i = iconeInstallee(cle(a)) || secours;
  return i ? image(i, s) : letterIco(nomAppli(a), s);
}

const epinglee = (c: string): boolean => (store.get<unknown>('barre', null) as string[] | null)?.includes?.('x:' + c) ?? false;
/** Appli de l'ordinateur à laquelle appartient une fenêtre, ou null si on ne la reconnaît pas. */
export function appliDe(w: ExtWin): string | null { const a = appliDeClasse(w.class, epinglee); return a ? 'x:' + a.cle : null; }
/** Icône d'une fenêtre d'une autre appli. */
export function extIco(w: ExtWin, s: number): string {
  const a = appliDe(w);
  return a ? icoAppli(a, s, w.icon) : w.icon ? image(w.icon, s) : letterIco(w.class || w.title, s);
}

/** Applis en train de démarrer, avec le nombre de fenêtres qu'elles avaient. */
const enRoute = new Map<string, { n: number; t: number }>();
const combien = (a: string): number => EXT.filter(w => appliDe(w) === a).length;
export const demarre = (a: string): boolean => enRoute.has(a);
function arrivee(a: string): void { const r = enRoute.get(a); if (!r) return; clearTimeout(r.t); enRoute.delete(a); emit('applis'); }
// Déjà ouverte, elle ajoute parfois un onglet plutôt qu'une fenêtre : tout changement compte.
on('ext:change', () => { for (const [a, r] of [...enRoute]) if (r.n || combien(a)) arrivee(a); });

/** Ouvre une appli, ou une nouvelle fenêtre. `discret` : sans notification (la barre des tâches montre déjà qu'elle démarre). */
export function ouvrirAppli(a: string, discret = false): void {
  if (!estInstallee(a)) { openApp(a); return; }
  // Un autre logiciel met quelques secondes à s'ouvrir : un deuxième clic impatient ne le lance pas deux fois.
  if (demarre(a)) return;
  const n = nomAppli(a) || 'L’appli';
  enRoute.set(a, { n: combien(a), t: window.setTimeout(() => arrivee(a), 6000) });
  emit('applis');
  launchInstalled(cle(a)).then(() => { if (!discret) toast(`${n} démarre…`, undefined, null); }, e => {
    arrivee(a); forgetInstalled();
    toast('Lancement impossible', errText(e), 'error');
  });
}
