import { G, tile } from '../core/glyphs';
import { isAudioName, isMediaName, type Entry } from '../fs';

/** Icône d'un fichier ou dossier à la taille s (px). */
export const fileIco = (e: Entry, s: number): string =>
  e.dir ? tile('#f2b33d', G.dir, s) : e.image ? tile('#e07a5f', G.img, s)
    : /\.(exe|msi|deb|appimage)$/i.test(e.name) ? tile('#5b7cfa', G.exe, s)
      : isAudioName(e.name) ? tile('#d6457a', G.music, s)
        : isMediaName(e.name) ? tile('#7c5cd6', G.media, s)
          : /\.pdf$/i.test(e.name) ? tile('#d93f3f', G.pdf, s)
            : /\.zip$/i.test(e.name) ? tile('#b58a3c', G.zip, s) : tile('#8796a8', G.txt, s);
