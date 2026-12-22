// @vitest-environment jsdom
import { describe, it, expect, beforeEach } from 'vitest';
import { openBrowserFS } from './browser';
import type { Data, FsStore } from './idb';
import { dir, txt, type DirNode } from './tree';

/** IndexedDB en mémoire, avec une place limitée. */
function faux(place = Infinity) {
  let arbre: string | null = null;
  const c = new Map<string, Data>();
  const total = () => [...c.values()].reduce((s, d) => s + d.length, 0);
  const S: FsStore = {
    load: async () => (arbre ? JSON.parse(arbre) as DirNode : null),
    save: async r => { arbre = JSON.stringify(r); },
    get: async id => c.get(id),
    put: async (id, d) => { if (total() + d.length > place) throw new Error('quota'); c.set(id, d); },
    del: async ids => { ids.forEach(i => c.delete(i)); },
    keys: async () => [...c.keys()]
  };
  return { S, c };
}
const gros = (n: number) => new Uint8Array(n).fill(7);

describe('fichiers du site dans IndexedDB', () => {
  beforeEach(() => localStorage.clear());

  it('reprend les fichiers du localStorage, puis les en retire', async () => {
    const long = 'é'.repeat(5000);
    localStorage.setItem('lumen.fs', JSON.stringify(dir({ Documents: dir({ 'court.txt': txt('abc'), 'long.txt': txt(long) }), Images: dir({ 'a.png': { t: 'img', c: 'data:image/png;base64,' + btoa('png') } }) })));
    const { S, c } = faux(), f = await openBrowserFS(async () => S);
    expect(await f.readText(['Documents', 'court.txt'])).toBe('abc');
    expect(await f.readText(['Documents', 'long.txt'])).toBe(long);
    expect(await f.readImage(['Images', 'a.png'])).toBe('data:image/png;base64,' + btoa('png'));
    expect((await f.details(['Documents']))['long.txt'].size).toBe(10_000);
    expect(c.size).toBe(2);
    expect(localStorage.getItem('lumen.fs')).toBeNull();
  });

  it('garde tout après un rechargement et ne laisse pas de contenu orphelin', async () => {
    const { S, c } = faux();
    let f = await openBrowserFS(async () => S);
    await f.writeBytes(['Documents', 'x.pdf'], gros(9000));
    await f.writeBytes(['Documents', 'x.pdf'], gros(8000));
    await f.copy(['Documents', 'x.pdf'], ['Images']);
    expect(c.size).toBe(2);
    f = await openBrowserFS(async () => S);
    expect(await f.readBytes(['Images', 'x.pdf'])).toHaveLength(8000);
    await f.remove(['Images', 'x.pdf']);
    await f.bin.empty();
    expect(c.size).toBe(1);
    expect(await f.readBytes(['Documents', 'x.pdf'])).toHaveLength(8000);
  });

  it('stockage plein : le signale, puis repart dès que de la place est libérée', async () => {
    const { S } = faux(10_000);
    let f = await openBrowserFS(async () => S);
    await f.writeBytes(['Documents', 'a.pdf'], gros(8000));
    await expect(f.writeBytes(['Documents', 'b.pdf'], gros(8000))).rejects.toMatchObject({ code: 'full' });
    expect(await f.readBytes(['Documents', 'b.pdf'])).toHaveLength(8000);
    await f.remove(['Documents', 'a.pdf']).catch(() => {});
    await f.bin.empty();
    f = await openBrowserFS(async () => S);
    expect(await f.stat(['Documents', 'a.pdf'])).toBeNull();
    expect(await f.readBytes(['Documents', 'b.pdf'])).toHaveLength(8000);
  });

  it('sans IndexedDB, garde le localStorage', async () => {
    const f = await openBrowserFS(async () => { throw new Error('bloqué'); });
    await f.writeText(['Documents', 'n.txt'], 'abc');
    expect(localStorage.getItem('lumen.fs')).toContain('n.txt');
  });
});
