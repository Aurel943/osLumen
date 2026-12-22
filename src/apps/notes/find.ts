/** Recherche et remplacement dans un texte (logique pure, testée). */
export interface Hit { a: number; b: number }

/** Toutes les occurrences, sans chevauchement. `cs` : respecter les majuscules. */
export function findAll(text: string, q: string, cs = false): Hit[] {
  if (!q) return [];
  // Le texte cherché est pris tel quel ; l'expression garde les positions exactes, même quand une majuscule change de longueur.
  const re = new RegExp(q.replace(/[.*+?^${}()|[\]\\]/g, '\\$&'), cs ? 'gu' : 'giu'), out: Hit[] = [];
  for (const m of text.matchAll(re)) out.push({ a: m.index, b: m.index + m[0].length });
  return out;
}

/** Première occurrence à partir de `pos` (ou dernière avant `pos` si `back`), en revenant au début ou à la fin. */
export function nextHit(hits: Hit[], pos: number, back = false): number {
  if (!hits.length) return -1;
  if (!back) { const i = hits.findIndex(h => h.a >= pos); return i < 0 ? 0 : i; }
  for (let i = hits.length - 1; i >= 0; i--) if (hits[i].b <= pos) return i;
  return hits.length - 1;
}

export function replaceAll(text: string, hits: Hit[], by: string): string {
  let out = '', p = 0;
  for (const h of hits) { out += text.slice(p, h.a) + by; p = h.b; }
  return out + text.slice(p);
}
