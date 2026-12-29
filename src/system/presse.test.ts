// @vitest-environment jsdom
import { beforeEach, describe, expect, it, vi } from 'vitest';
import { S } from '../settings/state';
import { clearClipboard, clipItems, initClipboard, passer } from '../shell/clipboard';
import { getClip, isCut, paste, pasteLabel, take } from '../apps/files/echange';
import { setFS, type FileSystem } from '../fs';
import { recevoir } from './presse';

const copy = vi.fn(async (p: string[]) => p.at(-1)!), move = vi.fn(async () => {});
initClipboard();

describe('presse-papiers partagé avec les autres applis', () => {
  beforeEach(() => {
    document.body.innerHTML = '<div id="toasts"></div>';
    setFS({ kind: 'tauri', copy, move, list: async () => [], measure: async () => ({ taille: 1, fichiers: 1, dossiers: 0, cree: 0, modifie: 0, partiel: false }) } as unknown as FileSystem);
    copy.mockClear(); move.mockClear();
    S.clipHist = true; recevoir({ genre: 'autre' }); clearClipboard();
  });

  it('garde les textes copiés ailleurs, sauf si l’historique est coupé', () => {
    recevoir({ genre: 'texte', texte: 'bonjour' });
    S.clipHist = false;
    recevoir({ genre: 'texte', texte: 'non' });
    expect(clipItems()).toEqual(['bonjour']);
  });
  it('ne garde pas un émoji posé par Lumen, mais bien le texte suivant', () => {
    passer('🎉');
    recevoir({ genre: 'texte', texte: '🎉' });
    recevoir({ genre: 'texte', texte: 'suite' });
    expect(clipItems()).toEqual(['suite']);
  });
  it('colle les fichiers copiés dans une autre appli', async () => {
    recevoir({ genre: 'fichiers', chemins: ['Documents/a.txt'], couper: false, ailleurs: 0 });
    expect(pasteLabel()).toBe('Coller « a.txt »');
    expect(await paste(['Images'])).toEqual([['Images', 'a.txt']]);
    expect(copy).toHaveBeenCalledWith(['Documents', 'a.txt'], ['Images'], expect.objectContaining({ nom: 'a.txt' }));
  });
  it('déplace les fichiers coupés ailleurs, une seule fois', async () => {
    recevoir({ genre: 'fichiers', chemins: ['Documents/a.txt'], couper: true, ailleurs: 0 });
    expect(isCut(['Documents', 'a.txt'])).toBe(true);
    await paste(['Images']);
    expect(move).toHaveBeenCalledOnce();
    expect(getClip()).toBeNull();
  });
  it('un texte copié remplace les fichiers', () => {
    take([['a.txt']], false);
    recevoir({ genre: 'texte', texte: 'x' });
    expect(getClip()).toBeNull();
  });
  it('ne copie rien de ce que Lumen ne peut pas ouvrir', async () => {
    recevoir({ genre: 'fichiers', chemins: [], couper: true, ailleurs: 2 });
    expect(pasteLabel()).toBe('Coller');
    expect(await paste(['Images'])).toEqual([]);
    expect(copy).not.toHaveBeenCalled(); expect(move).not.toHaveBeenCalled();
  });
});
