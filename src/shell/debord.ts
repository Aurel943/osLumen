/** Barre des tâches trop courte : quels boutons montrer (calcul pur, testé). */

/** Place d'un bouton de taille normale, espace compris. */
export const PAS = 46;

/**
 * Rangs des boutons montrés, pour `n` boutons de `pas` pixels (espace compris) dans `place` pixels. Les derniers passent dans « Autres applis », dont le
 * bouton prend une place ; celui de l'appli active reste toujours montré, à la place du dernier.
 */
export function montres(n: number, place: number, actif: number, pas = PAS): Set<number> {
  const tous = [...Array(n).keys()];
  // Pas encore mesurée (page cachée) ou assez large : tout.
  if (place <= 0 || n * pas - 2 <= place) return new Set(tous);
  const v = Math.max(1, Math.floor((place + 2) / pas) - 1), vus = tous.slice(0, v);
  if (actif >= v) vus[v - 1] = actif;
  return new Set(vus);
}
