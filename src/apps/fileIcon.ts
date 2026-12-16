import { G, tile } from '../core/glyphs';
import type { Entry } from '../fs';

/** Icône d'un fichier ou dossier à la taille s (px). */
export const fileIco = (e: Entry, s: number): string =>
  e.dir ? tile('#f2b33d', G.dir, s) : e.image ? tile('#e07a5f', G.img, s) : tile('#8796a8', G.txt, s);
