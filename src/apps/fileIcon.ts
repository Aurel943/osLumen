import { G, tile } from '../core/glyphs';
import type { Entry } from '../fs';

/** Icône d'un fichier ou dossier à la taille s (px). */
export const fileIco = (e: Entry, s: number): string =>
  e.dir ? tile('#f2b33d', G.dir, s) : e.image ? tile('#e07a5f', G.img, s)
    : /\.(exe|msi)$/i.test(e.name) ? tile('#5b7cfa', G.exe, s) : tile('#8796a8', G.txt, s);
