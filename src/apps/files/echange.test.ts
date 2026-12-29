// @vitest-environment jsdom
import { beforeEach, describe, expect, it, vi } from 'vitest';
import { store } from '../../core/store';
import { oublier } from '../../core/historique';
import { fs, setFS, FsError, type Path } from '../../fs';
import { createBrowserFS } from '../../fs/browser';
import { nomLibre, prevoir } from './conflits';
import { getClip, paste, put, take } from './echange';
import { emit } from '../../core/bus';
import * as presse from '../../system/presse';
import { decaler, detacher, epingler, estFavori, favoris } from './favoris';
import { reste, transferer } from './transfert';
import { undo, undoRename } from '../undo';

const A: Path = ['Documents', 'A'], B: Path = ['Documents', 'B'];
const texte = (p: Path) => fs().readText(p);
const noms = async (p: Path) => (await fs().list(p)).map(e => e.name).sort();
/** Répond à la question ouverte, comme un clic. */
const repondre = async (r: string, tous = false) => {
  const b = await vi.waitFor(() => { const x = document.querySelector<HTMLElement>(`.dlg ${r}`); if (!x) throw new Error('pas de question'); return x; });
  if (tous) document.querySelector<HTMLInputElement>('.dlg label input')!.checked = true;
  b.click();
};

beforeEach(async () => {
  store.clear(); oublier(); document.body.innerHTML = '<div id="toasts"></div>';
  setFS(createBrowserFS());
  for (const d of [A, B]) await fs().mkdir(d);
  await fs().writeText([...A, 'x.txt'], 'nouveau'); await fs().writeText([...B, 'x.txt'], 'ancien');
});

describe('nom déjà pris', () => {
  it('remplacer : l’ancien va à la corbeille, Annuler remet tout', async () => {
    const p = put([[...A, 'x.txt']], B, true); await repondre('[data-r=remplacer]');
    expect(await p).toEqual([[...B, 'x.txt']]);
    expect([await texte([...B, 'x.txt']), await noms(B), await noms(A)]).toEqual(['nouveau', ['x.txt'], []]);
    expect((await fs().bin.list()).map(i => i.name)).toEqual(['x.txt']);
    await undo();
    expect([await texte([...A, 'x.txt']), await texte([...B, 'x.txt'])]).toEqual(['nouveau', 'ancien']);
    expect(await fs().bin.list()).toEqual([]);
  });
  it('remplacer par une copie, puis Annuler : c’est bien l’ancien qui revient', async () => {
    const p = put([[...A, 'x.txt']], B, false); await repondre('[data-r=remplacer]'); await p;
    await undo();
    expect([await texte([...A, 'x.txt']), await texte([...B, 'x.txt'])]).toEqual(['nouveau', 'ancien']);
  });
  it('garder les deux, ignorer, annuler', async () => {
    let p = put([[...A, 'x.txt']], B, false); await repondre('[data-r=garder]'); await p;
    expect(await noms(B)).toEqual(['x - Copie.txt', 'x.txt']);
    for (const r of ['[data-r=ignorer]', '[data-non]']) { p = put([[...A, 'x.txt']], B, true); await repondre(r); expect(await p).toEqual([]); }
    p = put([[...A, 'x.txt']], B, true); await repondre('[data-r=garder]'); await p;
    expect([await noms(A), await noms(B)]).toEqual([[], ['x (2).txt', 'x - Copie.txt', 'x.txt']]);
  });
  it('une seule réponse pour tous les noms déjà pris', async () => {
    await fs().writeText([...A, 'y.txt'], 'y2'); await fs().writeText([...B, 'y.txt'], 'y1'); await fs().writeText([...A, 'z.txt'], 'z');
    const p = put([[...A, 'x.txt'], [...A, 'y.txt'], [...A, 'z.txt']], B, true); await repondre('[data-r=remplacer]', true); await p;
    expect([await noms(A), await texte([...B, 'x.txt']), await texte([...B, 'y.txt'])]).toEqual([[], 'nouveau', 'y2']);
  });
  it('si l’ancien ne peut pas partir, rien ne change', async () => {
    const f = fs(), vrai = f.remove.bind(f);
    f.remove = async p => { if (p.join('/') === 'Documents/B/x.txt') throw new FsError('denied'); return vrai(p); };
    const p = put([[...A, 'x.txt']], B, true); await repondre('[data-r=remplacer]');
    expect(await p).toEqual([]);
    expect([await texte([...A, 'x.txt']), await texte([...B, 'x.txt']), await noms(B)]).toEqual(['nouveau', 'ancien', ['x.txt']]);
  });
  it('copie sur place : pas de question ; un dossier n’est pas remplacé par ce qu’il contient', async () => {
    expect(await put([[...A, 'x.txt']], A, false)).toEqual([[...A, 'x - Copie.txt']]);
    await fs().mkdir([...A, 'A']);
    const q = vi.fn(async () => ({ r: 'remplacer' as const, tous: false }));
    expect(await prevoir([[...A, 'A']], ['Documents'], true, q)).toEqual([{ p: [...A, 'A'], nom: 'A (2)' }]);
    expect(q).toHaveBeenCalledWith(expect.objectContaining({ dedans: true }));
  });
  it('deux éléments du même nom venus de deux dossiers : les deux arrivent', async () => {
    const C: Path = ['Documents', 'C']; await fs().mkdir(C);
    expect((await put([[...A, 'x.txt'], [...B, 'x.txt']], C, false)).map(p => p.at(-1))).toEqual(['x.txt', 'x - Copie.txt']);
  });
  it('nom libre', () => {
    expect(nomLibre(['a.txt'], 'a.txt', true, false)).toBe('a (2).txt');
    expect(nomLibre(['v1.2'], 'v1.2', true, true)).toBe('v1.2 (2)');
    expect(nomLibre(['a.txt'], 'a.txt', false, false)).toBe('a - Copie.txt');
  });
});

describe('presse-papiers des fichiers', () => {
  it('coupé puis collé : vidé après l’arrivée ; question annulée : on peut recoller', async () => {
    const vider = vi.spyOn(presse, 'vider');
    take([[...A, 'x.txt']], true);
    let p = paste(B); await repondre('[data-non]'); expect(await p).toEqual([]);
    expect([getClip()?.items, vider.mock.calls.length]).toEqual([[[...A, 'x.txt']], 0]);
    p = paste(B); await repondre('[data-r=garder]'); expect((await p).length).toBe(1);
    expect([getClip(), vider.mock.calls.length]).toEqual([null, 1]);
    vider.mockRestore();
  });
  it('un texte copié pendant le déplacement n’est pas effacé', async () => {
    const vider = vi.spyOn(presse, 'vider');
    take([[...A, 'x.txt']], true);
    const p = paste(B); emit('presse', { genre: 'texte', texte: 'mot' }); await repondre('[data-r=garder]'); await p;
    expect(vider).not.toHaveBeenCalled();
    vider.mockRestore();
  });
});

describe('transferts', () => {
  it('« Annuler » arrête l’élément en cours et les suivants, et garde ceux déjà arrivés', async () => {
    vi.useFakeTimers({ toFake: ['setTimeout', 'clearTimeout'] });
    try {
      const finis: number[] = [];
      let n = 0;
      fs().copy = (p, _d, o) => (n++ ? new Promise((_, ko) => { o!.signal!.addEventListener('abort', () => ko(new FsError('cancel'))); }) : Promise.resolve(p.at(-1)!));
      const t = transferer([1, 2, 3].map(() => ({ p: [...A, 'x.txt'], dir: B })), false, i => { finis.push(i); });
      await vi.advanceTimersByTimeAsync(1000);
      const c = document.querySelector<HTMLElement>('.copie')!;
      expect(c.querySelector('b')!.textContent).toBe('Copie de 3 éléments vers « B »');
      c.querySelector('button')!.click();
      expect(await t).toEqual({ ko: [], laisses: 0, annule: true });
      expect([finis, n, document.querySelector('.copie')]).toEqual([[0], 2, null]);
    } finally { vi.useRealTimers(); }
  });
  it('temps restant', () => {
    expect([reste(1, 100, 1000), reste(50, 100, 4000), reste(25, 100, 10_000), reste(10, 100, 20_000), reste(1, 100, 60_000)]).toEqual(['', 'encore quelques secondes', 'encore 30 s', 'encore 3 min', 'encore 1 h 39']);
  });
});

describe('favoris', () => {
  it('épingler, ranger, retirer, annuler', async () => {
    epingler([A]); epingler([B]); epingler([A]);
    expect(favoris()).toEqual([B, A]);
    decaler(A, -1); expect(favoris()).toEqual([A, B]);
    epingler([B], 0); expect(favoris()).toEqual([B, A]);
    detacher(B); expect(estFavori(B)).toBe(false);
    await undo(); expect(favoris()).toEqual([B, A]);
  });
  it('suivent un dossier renommé ou déplacé, et reviennent avec Annuler', async () => {
    await fs().mkdir([...A, 'S']); epingler([[...A, 'S']]);
    await fs().rename(A, 'Z'); undoRename(A, 'Z');
    expect(favoris()).toEqual([['Documents', 'Z', 'S']]);
    await put([['Documents', 'Z']], ['Images'], true);
    expect(favoris()).toEqual([['Images', 'Z', 'S']]);
    await undo(); await undo();
    expect(favoris()).toEqual([[...A, 'S']]);
  });
});
