/** Dossiers épinglés dans la colonne de gauche de Fichiers (clé « favoris »), dans l'ordre choisi. */
import { emit } from '../../core/bus';
import { noter } from '../../core/historique';
import { store } from '../../core/store';
import { sameOrInside, type Path } from '../../fs/types';
import { segLabel } from '../../fs/disks';
import { same } from './chemins';

const bon = (p: unknown): p is Path => Array.isArray(p) && p.length > 0 && p.every(s => typeof s === 'string' && s);
export const favoris = (): Path[] => { const l = store.get<unknown>('favoris', []); return Array.isArray(l) ? l.filter(bon) : []; };
export const estFavori = (p: Path): boolean => favoris().some(f => same(f, p));
const garder = (l: Path[]): void => { store.set('favoris', l); emit('favoris'); };
function changer(l: Path[], texte: string): void {
  const avant = favoris(); garder(l);
  noter('fichier', texte, () => garder(avant));
}
const dire = (l: Path[]): string => (l.length === 1 ? `« ${segLabel(l[0].at(-1)!)} »` : `${l.length} dossiers`);

/** Épingle ces dossiers, avant le favori n° `ou` (à la fin sinon) ; ceux qui y sont déjà changent de place. */
export function epingler(l: Path[], ou = favoris().length): void {
  const ici = favoris(), neufs = l.filter(p => p.length && !ici.some(f => same(f, p)));
  const avant = ici.slice(0, ou).filter(f => !l.some(p => same(p, f))), apres = ici.slice(ou).filter(f => !l.some(p => same(p, f)));
  const nv = [...avant, ...l.filter(p => p.length), ...apres];
  if (nv.length === ici.length && nv.every((p, i) => same(p, ici[i]))) return;
  changer(nv, neufs.length ? `Favori ajouté : ${dire(neufs)}` : 'Favoris réordonnés');
}
export function detacher(p: Path): void { if (estFavori(p)) changer(favoris().filter(f => !same(f, p)), `Favori retiré : ${dire([p])}`); }
export function decaler(p: Path, de: number): void {
  const l = favoris(), i = l.findIndex(f => same(f, p)), j = i + de; if (i < 0 || j < 0 || j >= l.length) return;
  [l[i], l[j]] = [l[j], l[i]]; changer(l, 'Favoris réordonnés');
}
/** Dossier renommé ou déplacé dans Lumen : les favoris le suivent. */
export function suivreFavoris(de: Path, vers: Path): void {
  const l = favoris(); if (!l.some(f => sameOrInside(f, de))) return;
  garder(l.map(f => (sameOrInside(f, de) ? [...vers, ...f.slice(de.length)] : f)));
}
