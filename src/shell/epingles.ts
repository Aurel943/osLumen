/** Applis choisies pour la barre des tâches et pour le bureau : épingler, détacher, réordonner. */
import { emit } from '../core/bus';
import { store } from '../core/store';
import { getApps } from '../wm/wm';
import { estInstallee, existe } from './applis';
import type { MenuItem } from './contextmenu';
import type { Case } from './grille';

/** Barre des tâches au premier démarrage. */
export const PINNED = ['files', 'web', 'store', 'notes', 'calc', 'paint', 'term', 'settings'];
/** Bureau au premier démarrage, avant les fichiers du dossier Bureau. */
export const DESK = ['files', 'trash', 'notes', 'paint', 'term', 'ttt', 'about'];

/**
 * Applis de Lumen qui existent encore, sans doublon. Celles de l'ordinateur (« x:… ») restent toujours : la liste arrive
 * après le démarrage, et une appli réinstallée retrouve sa place. L'affichage ne montre que celles qui existent.
 */
const propre = (v: unknown, d: string[]): string[] => Array.isArray(v) ? [...new Set(v as string[])].filter(a => estInstallee(a) || getApps()[a]) : d.filter(a => getApps()[a]);

export const pins = (): string[] => propre(store.get<unknown>('barre', null), PINNED);
export function setPins(l: string[]): void { store.set('barre', l); emit('epingles'); }
export const isPinned = (a: string): boolean => pins().includes(a);
/** Épingle a, à la fin ou à la place `i` parmi les applis affichées. */
export function pin(a: string, i = Infinity): void {
  const l = pins().filter(x => x !== a), apres = l.filter(existe)[i];
  l.splice(apres ? l.indexOf(apres) : l.length, 0, a); setPins(l);
}
export const unpin = (a: string): void => setPins(pins().filter(x => x !== a));

interface Bureau { apps?: string[]; pos?: Record<string, Case>; taille?: 'p' | 'm' | 'g' }
const bureau = (): Bureau => store.get<Bureau>('bureau', {});
const garder = (b: Partial<Bureau>): void => { store.set('bureau', { ...bureau(), ...b }); };
export const deskApps = (): string[] => propre(bureau().apps ?? null, DESK);
export const setDeskApps = (l: string[]): void => { garder({ apps: l }); emit('epingles'); };
export const deskPos = (): Record<string, Case> => bureau().pos ?? {};
export const setDeskPos = (pos: Record<string, Case>): void => garder({ pos });
export const deskSize = (): 'p' | 'm' | 'g' => bureau().taille ?? 'm';
export const setDeskSize = (taille: 'p' | 'm' | 'g'): void => { garder({ taille }); emit('epingles'); };

/** Choix communs au menu Démarrer, à la barre et au bureau. */
export function pinItems(a: string): MenuItem[] {
  const surBureau = deskApps().includes(a);
  return [
    isPinned(a) ? ['Détacher de la barre des tâches', () => unpin(a)] : ['Épingler à la barre des tâches', () => pin(a)],
    surBureau ? ['Retirer du bureau', () => setDeskApps(deskApps().filter(x => x !== a))] : ['Ajouter au bureau', () => setDeskApps([...deskApps(), a])],
  ];
}
