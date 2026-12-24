/** Applis choisies pour la barre des tâches et pour le bureau : épingler, détacher, réordonner. */
import { emit } from '../core/bus';
import { store } from '../core/store';
import { getApps } from '../wm/wm';
import { noter } from '../core/historique';
import { changerCourant, courant, espaces, poserEspace } from '../settings/espaces';
import { estInstallee, existe, nomAppli } from './applis';
import type { MenuItem } from './contextmenu';
import type { Case } from './grille';

/** Barre des tâches au premier démarrage. */
export const PINNED = ['files', 'web', 'assistant', 'store', 'notes', 'calc', 'paint', 'term', 'settings'];
/** Bureau au premier démarrage, avant les fichiers du dossier Bureau. */
export const DESK = ['files', 'trash', 'notes', 'paint', 'term', 'ttt', 'about'];

/**
 * Applis de Lumen qui existent encore, sans doublon. Celles de l'ordinateur (« x:… ») restent toujours : la liste arrive
 * après le démarrage, et une appli réinstallée retrouve sa place. L'affichage ne montre que celles qui existent.
 */
const propre = (v: unknown, d: string[]): string[] => Array.isArray(v) ? [...new Set(v as string[])].filter(a => estInstallee(a) || getApps()[a]) : d.filter(a => getApps()[a]);

/** « « Firefox » ajouté à la barre des tâches », d'après ce qui change. */
export function difference(avant: string[], apres: string[], ou: string, de: string, sinon: string): string {
  const plus = apres.filter(a => !avant.includes(a)), moins = avant.filter(a => !apres.includes(a)), nom = (a: string) => `« ${nomAppli(a) || a.replace(/^x:/, '')} »`;
  return plus.length === 1 && !moins.length ? `${nom(plus[0])} ajouté ${ou}` : moins.length === 1 && !plus.length ? `${nom(moins[0])} retiré ${de}` : sinon;
}
/** Défait le passage de `avant` à `apres` dans la liste d'aujourd'hui, sans perdre ce qui a changé depuis. */
export function inverse(ici: string[], avant: string[], apres: string[]): string[] {
  if ([...avant].sort().join() === [...apres].sort().join()) return [...avant.filter(a => ici.includes(a)), ...ici.filter(a => !avant.includes(a))];
  const l = ici.filter(a => avant.includes(a) || !apres.includes(a));
  avant.forEach((a, i) => { if (!apres.includes(a) && !l.includes(a)) l.splice(Math.min(i, l.length), 0, a); });
  return l;
}
/** Barre commune, ou celle de l'espace affiché s'il a la sienne. */
export const pins = (): string[] => propre(courant()?.barre ?? store.get<unknown>('barre', null), PINNED);
export function setPins(l: string[]): void {
  const e = courant(), avant = pins(), propreA = e?.barre ? e.id : '';
  if (l.join() === avant.join()) return;
  if (propreA) changerCourant({ barre: l }); else store.set('barre', l);
  emit('epingles');
  noter('bureau', difference(avant, l, 'à la barre des tâches', 'de la barre des tâches', 'Barre des tâches réordonnée'), () => {
    const i = propreA ? espaces().findIndex(x => x?.id === propreA) : -1;
    if (i >= 0) poserEspace(i, { ...espaces()[i]!, barre: inverse(espaces()[i]!.barre ?? avant, avant, l) }); else if (!propreA) store.set('barre', inverse(propre(store.get<unknown>('barre', null), PINNED), avant, l));
    emit('epingles');
  });
}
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
export function setDeskApps(l: string[]): void {
  const avant = deskApps(); if (l.join() === avant.join()) return;
  garder({ apps: l }); emit('epingles');
  noter('bureau', difference(avant, l, 'au bureau', 'du bureau', 'Icônes du bureau modifiées'), () => { garder({ apps: inverse(deskApps(), avant, l) }); emit('epingles'); });
}
export const deskPos = (): Record<string, Case> => bureau().pos ?? {};
/** `texte` : geste de la personne, à retenir dans l'historique. */
export function setDeskPos(pos: Record<string, Case>, texte = ''): void {
  const avant = deskPos(); garder({ pos });
  if (texte) noter('bureau', texte, () => { garder({ pos: avant }); emit('epingles'); }, 'pos');
}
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
