import { G, tile } from '../core/glyphs';
import type { FNode } from '../fs/tree';

/** Icône d'un fichier ou dossier à la taille s (px). */
export const fileIco = (n: FNode, s: number): string =>
  n.t === 'dir' ? tile('#f2b33d', G.dir, s) : n.t === 'img' ? tile('#e07a5f', G.img, s) : tile('#8796a8', G.txt, s);
