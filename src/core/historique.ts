/**
 * Tout ce qu'on vient de faire et qui peut se défaire : fichiers, réglages, fenêtres fermées, barre des tâches, bureau…
 * Un seul historique, montré par l'appli « Annuler » (Ctrl + Alt + U). Gardé jusqu'à la fin de la session.
 */
import { emit } from './bus';

export type Genre = 'fichier' | 'reglage' | 'fenetre' | 'bureau' | 'espace' | 'agenda';
export interface Geste {
  id: number; genre: Genre; texte: string; quand: number;
  /** Même clé coup sur coup (curseur, icône déplacée plusieurs fois) : une seule ligne, qui revient au tout début. */
  cle?: string;
  run: () => void | Promise<void>;
  etat: 'pret' | 'encours' | 'annule';
}
const MAX = 60, SUITE = 20_000;
/** Du plus ancien au plus récent. */
let L: Geste[] = [], n = 0, muet = 0;

export const gestes = (): readonly Geste[] => L;
export const dernier = (genre?: Genre): Geste | undefined => L.filter(g => g.etat === 'pret' && (!genre || g.genre === genre)).at(-1);

/** Retient un geste et la façon de le défaire. Rien pendant une annulation : elle ne s'annule pas elle-même. */
export function noter(genre: Genre, texte: string, run: Geste['run'], cle?: string, maintenant = Date.now()): void {
  if (muet) return;
  const d = L.at(-1);
  if (cle && d?.cle === cle && d.etat === 'pret' && maintenant - d.quand < SUITE) { d.texte = texte; d.quand = maintenant; emit('historique'); return; }
  L.push({ id: ++n, genre, texte, quand: maintenant, cle, run, etat: 'pret' });
  if (L.length > MAX) L = L.slice(-MAX);
  emit('historique');
}
/** Exécute f sans rien retenir : remise en place, démarrage, changement fait par Lumen lui-même. */
export function sansNoter<T>(f: () => T): T { muet++; try { return f(); } finally { muet--; } }

/** Défait un geste ; renvoie son texte. Lève l'erreur si ce n'est plus possible : il reste alors dans la liste. */
export async function defaire(id: number): Promise<string | null> {
  const g = L.find(x => x.id === id); if (!g || g.etat !== 'pret') return null;
  g.etat = 'encours'; emit('historique');
  // Seule la partie immédiate est muette : ce que la personne fait pendant une longue copie reste retenu.
  try { await sansNoter(g.run); g.etat = 'annule'; } catch (e) { g.etat = 'pret'; throw e; } finally { emit('historique'); }
  return g.texte;
}
/** Remet dans `ici` les éléments qui différaient entre `avant` et `apres`, sans toucher à ce qui a changé depuis. */
export function remettre<T extends { id: string }>(ici: T[], avant: T[], apres: T[]): T[] {
  const txt = (l: T[], id: string) => { const x = l.find(e => e.id === id); return x ? JSON.stringify(x) : ''; };
  const ids = new Set([...avant, ...apres].map(e => e.id).filter(id => txt(avant, id) !== txt(apres, id)));
  return [...ici.filter(e => !ids.has(e.id)), ...avant.filter(e => ids.has(e.id))];
}
export function oublier(genre?: Genre): void { L = genre ? L.filter(g => g.genre !== genre) : []; emit('historique'); }
