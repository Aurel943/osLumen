/** Classement des résultats de recherche (fonction pure, testée). */
import { plier } from '../fs/texte';

/** 0 : le nom exact ; 1 : début du nom ; 2 : début d'un mot ; 3 : au milieu ; 4 : par ses mots-clés ; Infinity : ne correspond pas. */
export function rang(q: string, nom: string, mots = ''): number {
  const s = plier(q.trim()).replace(/[’']/g, ' '), n = plier(nom).replace(/[’']/g, ' ');
  if (!s) return Infinity;
  if (n === s) return 0;
  if (n.startsWith(s)) return 1;
  const debut = (t: string, m: string) => t.split(/[\s\-_.(/]+/).some(x => x.startsWith(m)), l = s.split(/\s+/);
  if (n.includes(' ' + s) || l.every(m => debut(n, m))) return 2;
  if (s.length > 1 && n.includes(s)) return 3;
  const k = plier(mots).replace(/[’']/g, ' ');
  // Une ou deux lettres : les mots-clés donneraient n'importe quoi. « virus » trouve aussi « antivirus ».
  return s.length > 2 && l.every(m => debut(n, m) || debut(k, m) || (m.length > 3 && k.includes(m))) ? 4 : Infinity;
}
