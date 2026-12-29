import { isAudioName, isMediaName, type Entry } from '../../fs';

export interface Item { key: string; e: Entry; size: number; mtime: number; /** Dossier d'un résultat de recherche. */ where: string }
export type SortKey = 'name' | 'mtime' | 'kind' | 'size';

/** Type lisible d'un élément. */
export function kindOf(e: Entry): string {
  if (e.dir) return 'Dossier';
  if (e.image) return 'Image';
  if (isAudioName(e.name)) return 'Son';
  if (isMediaName(e.name)) return 'Vidéo';
  const x = /\.([\p{L}\p{N}]{1,8})$/u.exec(e.name)?.[1].toLowerCase();
  return x === 'pdf' ? 'Document PDF' : x === 'zip' ? 'Archive' : x === 'txt' || x === 'md' ? 'Texte' : x === 'exe' || x === 'msi' ? 'Programme' : x === 'deb' || x === 'appimage' ? 'Appli Linux' : x ? `Fichier ${x.toUpperCase()}` : 'Fichier';
}

const collator = new Intl.Collator('fr', { numeric: true });
/** Dossiers d'abord, puis selon la colonne choisie ; à égalité, par nom (« 2 » avant « 10 »). */
export function sortItems(v: Item[], k: SortKey, desc: boolean): Item[] {
  const s = desc ? -1 : 1, name = (a: Item, b: Item) => collator.compare(a.e.name, b.e.name);
  return [...v].sort((a, b) => (+b.e.dir - +a.e.dir)
    || s * (k === 'name' ? name(a, b) : k === 'size' ? a.size - b.size : k === 'mtime' ? a.mtime - b.mtime : collator.compare(kindOf(a.e), kindOf(b.e)))
    || name(a, b));
}
