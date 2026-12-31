import { describe, it, expect, beforeEach, vi } from 'vitest';

// Faux dossier personnel en mémoire, à la place des API Tauri.
type Node = { dir: true; c: Record<string, Node> } | { dir: false; data: string };
let home: Node;
const D = (c: Record<string, Node> = {}): Node => ({ dir: true, c });
const F = (data: string): Node => ({ dir: false, data });
const at = (rel: string): Node | undefined => rel.split('/').filter(Boolean).reduce<Node | undefined>((n, s) => n && n.dir ? n.c[s] : undefined, home);
const parent = (rel: string): [Node & { dir: true }, string] => {
  const parts = rel.split('/'), name = parts.pop()!, p = at(parts.join('/'));
  if (!p || !p.dir) throw new Error('No such file or directory');
  return [p, name];
};
const faire = async (cmd: string, args: { path: string } & Record<string, unknown>, o?: { headers: { path: string } }): Promise<void> => {
  if (cmd === 'fs_write') { const [p, n] = parent(decodeURIComponent(o!.headers.path)); p.c[n] = F(new TextDecoder().decode(args as unknown as Uint8Array)); return; }
  const [p, n] = parent(args.path); delete p.c[n];
};
const invoke = vi.fn(faire);

vi.mock('@tauri-apps/api/core', () => ({ invoke: (c: string, a: { path: string }, o?: { headers: { path: string } }) => (o ? invoke(c, a, o) : invoke(c, a)) }));
let annoncer: (e: unknown) => void = () => {};
vi.mock('@tauri-apps/api/event', () => ({ listen: async (_: string, f: (e: unknown) => void) => { annoncer = f; } }));
vi.mock('@tauri-apps/api/path', () => ({
  homeDir: async () => '/home/ana',
  desktopDir: async () => '/home/ana/Bureau',
  documentDir: async () => '/home/ana/Documents',
  pictureDir: async () => '/home/ana/Images',
  downloadDir: async () => '/home/ana/Téléchargements',
  audioDir: async () => { throw new Error('inconnu'); },
  videoDir: async () => '/home/ana/Vidéos'
}));
vi.mock('@tauri-apps/plugin-fs', () => ({
  BaseDirectory: { Home: 21 },
  exists: async (r: string) => !!at(r),
  stat: async (r: string) => { const n = at(r); if (!n) throw new Error('No such file or directory'); return { isDirectory: n.dir, isFile: !n.dir }; },
  readDir: async (r: string) => { const n = at(r); if (!n || !n.dir) throw new Error('No such file or directory'); return Object.entries(n.c).map(([name, x]) => ({ name, isDirectory: x.dir, isFile: !x.dir, isSymlink: false })); },
  readTextFile: async (r: string) => { const n = at(r); if (!n || n.dir) throw new Error('No such file or directory'); return n.data; },
  readFile: async (r: string) => { const n = at(r); if (!n || n.dir) throw new Error('No such file or directory'); return new TextEncoder().encode(n.data); },
  mkdir: async (r: string) => { const [p, n] = parent(r); p.c[n] = D(); },
  rename: async (a: string, b: string) => { const [pa, na] = parent(a), [pb, nb] = parent(b); pb.c[nb] = pa.c[na]; delete pa.c[na]; }
}));

const { createTauriFS, relativeToHome } = await import('./tauri');
const { roots } = await import('./disks');

beforeEach(() => {
  invoke.mockReset(); invoke.mockImplementation(faire);
  home = D({
    Bureau: D({ 'a.txt': F('A') }),
    Documents: D({ 'note.txt': F('bonjour'), Sous: D({ 'photo.JPG': F('img') }) }),
    Images: D(),
    '.ssh': D({ id: F('secret') }),
    '.profile': F('x')
  });
});

describe('relativeToHome', () => {
  it('rend un chemin relatif au dossier personnel', () => {
    expect(relativeToHome('/home/ana', '/home/ana/Documents')).toEqual(['Documents']);
    expect(relativeToHome('/home/ana/', '/home/ana')).toEqual([]);
    expect(relativeToHome('C:\\Users\\Ana', 'C:\\Users\\Ana\\Desktop')).toEqual(['Desktop']);
    expect(relativeToHome('/home/ana', '/home/anabel/x')).toBeNull();
    expect(relativeToHome('/home/ana', '/mnt/x')).toBeNull();
  });
});

describe('système de fichiers Tauri', () => {
  it('trouve les dossiers usuels et ignore ceux qui manquent', async () => {
    const f = await createTauriFS();
    expect(f.special).toEqual({ desktop: ['Bureau'], documents: ['Documents'], pictures: ['Images'] });
    expect((await f.places()).map(p => p.label)).toEqual(['Dossier personnel', 'Bureau', 'Documents', 'Images']);
  });
  it('masque les fichiers cachés et refuse d’y accéder', async () => {
    const f = await createTauriFS();
    expect((await f.list([])).map(e => e.name).sort()).toEqual(['Bureau', 'Documents', 'Images']);
    expect(await f.stat(['.ssh'])).toBeNull();
    await expect(f.readText(['.ssh', 'id'])).rejects.toMatchObject({ code: 'denied' });
    await expect(f.rename(['Documents', 'note.txt'], '.cache')).rejects.toMatchObject({ code: 'denied' });
  });
  it('reconnaît les images par extension', async () => {
    const f = await createTauriFS();
    expect(await f.stat(['Documents', 'Sous', 'photo.JPG'])).toMatchObject({ image: true, dir: false });
    expect(await f.readImage(['Documents', 'Sous', 'photo.JPG'])).toBe('data:image/jpeg;base64,' + btoa('img'));
  });
  it('lit, écrit, crée et renomme', async () => {
    const f = await createTauriFS();
    expect(await f.readText(['Documents', 'note.txt'])).toBe('bonjour');
    await f.writeText(['Documents', 'n.txt'], 'abc');
    await f.writeImage(['Images', 'd.png'], 'data:image/png;base64,' + btoa('png!'));
    expect(await f.readText(['Images', 'd.png'])).toBe('png!');
    // D'un seul coup, par la commande Rust : un disque plein ne laisse jamais un fichier vidé.
    expect(invoke).toHaveBeenCalledWith('fs_write', expect.any(Uint8Array), { headers: { path: 'Documents%2Fn.txt' } });
    await f.mkdir(['Documents', 'Nouveau']);
    await expect(f.mkdir(['Documents', 'Nouveau'])).rejects.toMatchObject({ code: 'exists' });
    await expect(f.rename(['Documents', 'n.txt'], 'note.txt')).rejects.toMatchObject({ code: 'exists' });
    await f.rename(['Documents', 'n.txt'], 'm.txt');
    expect(await f.readText(['Documents', 'm.txt'])).toBe('abc');
    await expect(f.list(['Documents', 'note.txt'])).rejects.toMatchObject({ code: 'not-dir' });
  });
  it('supprime toujours par la corbeille du système, jamais la racine', async () => {
    const f = await createTauriFS();
    expect(await f.remove(['Documents', 'note.txt'])).toBe('trash');
    expect(invoke).toHaveBeenCalledWith('move_to_trash', { path: 'Documents/note.txt' });
    await expect(f.remove([])).rejects.toMatchObject({ code: 'denied' });
    await expect(f.remove(['.ssh'])).rejects.toMatchObject({ code: 'denied' });
    expect(invoke).toHaveBeenCalledTimes(1);
  });
  it('cherche en profondeur, sans les dossiers cachés', async () => {
    const f = await createTauriFS();
    expect(await f.search('photo', 10)).toEqual([['Documents', 'Sous', 'photo.JPG']]);
    expect(await f.search('id', 10)).toEqual([]);
  });
  it('disque externe : chemins absolus, copie et déplacement par la commande Rust', async () => {
    const f = await createTauriFS();
    (home as Node & { dir: true }).c.media = D({ ana: D({ CLE: D({ 'x.txt': F('clé'), 'Vidéos': D() }) }) });
    await expect(f.list(['disque:CLE'])).rejects.toMatchObject({ code: 'not-found' });
    roots.set('disque:CLE', '/media/ana/CLE');
    try {
      expect((await f.places()).at(-1)).toEqual({ path: ['disque:CLE'], label: 'CLE', disk: true });
      expect(await f.readText(['disque:CLE', 'x.txt'])).toBe('clé');
      invoke.mockImplementation(async () => {});
      await f.move(['disque:CLE', 'x.txt'], ['disque:CLE', 'Vidéos']);
      expect(invoke).toHaveBeenLastCalledWith('fs_transfer', { from: 'disque:CLE/x.txt', dir: 'disque:CLE/Vidéos', name: 'x.txt', cut: true });
      await f.copy(['Documents', 'note.txt'], ['disque:CLE']);
      expect(invoke).toHaveBeenLastCalledWith('fs_transfer', { from: 'Documents/note.txt', dir: 'disque:CLE', name: 'note.txt', cut: false });
      await f.move(['disque:CLE', 'Vidéos', 'x.txt'], ['Documents']);
      expect(invoke).toHaveBeenLastCalledWith('fs_transfer', { from: 'disque:CLE/Vidéos/x.txt', dir: 'Documents', name: 'x.txt', cut: true });
      // La racine d'un disque ne se copie, ne se déplace ni ne se supprime.
      await expect(f.remove(['disque:CLE'])).rejects.toMatchObject({ code: 'denied' });
      await expect(f.move(['disque:CLE'], ['Documents'])).rejects.toMatchObject({ code: 'denied' });
    } finally { roots.clear(); }
  });
  it('dans le dossier personnel aussi, la copie est confiée à la commande Rust, sans limite de nombre', async () => {
    const f = await createTauriFS();
    invoke.mockImplementation(async () => {});
    expect(await f.copy(['Documents', 'Sous'], ['Images'])).toBe('Sous');
    expect(invoke).toHaveBeenLastCalledWith('fs_transfer', { from: 'Documents/Sous', dir: 'Images', name: 'Sous', cut: false });
  });
  it('copie suivie : avancement reçu, puis arrêt demandé', async () => {
    const f = await createTauriFS(), stop = new AbortController(), vus: number[] = [];
    let refuser: (e: string) => void = () => {};
    invoke.mockImplementation(((c: string) => (c === 'fs_transfer' ? new Promise((_, ko) => { refuser = ko; }) : (refuser('copie annulée'), Promise.resolve()))) as never);
    const p = f.copy(['Documents', 'note.txt'], ['Images'], { signal: stop.signal, avance: a => vus.push(a.octets) });
    await vi.waitFor(() => expect(invoke).toHaveBeenCalledWith('fs_transfer', expect.objectContaining({ id: 1 })));
    annoncer({ payload: { id: 1, octets: 7, fichiers: 0 } }); annoncer({ payload: { id: 9, octets: 8, fichiers: 0 } });
    stop.abort();
    await expect(p).rejects.toMatchObject({ code: 'cancel' });
    expect(vus).toEqual([7]);
    expect(invoke).toHaveBeenLastCalledWith('fs_transfer_stop', { id: 1 });
  });
  it('dossiers système : lus et copiés par les commandes Rust, jamais écrits', async () => {
    const f = await createTauriFS(), x = ['systeme:', 'etc', 'fstab'];
    invoke.mockImplementation((async (c: string) => (c === 'systeme_lister' ? [{ nom: '.x', dossier: false, lien: false, taille: 3, modifie: 5 }] : c === 'systeme_lire' ? new TextEncoder().encode('UUID').buffer : undefined)) as never);
    expect(f.systeme!.at(-1)!.path).toEqual(['systeme:', 'home', 'ana', '.config']);
    expect(await f.list(['systeme:', 'etc'])).toEqual([{ name: '.x', dir: false, image: false }]);
    expect(await f.readText(x)).toBe('UUID');
    expect(invoke).toHaveBeenLastCalledWith('systeme_lire', { path: 'systeme:/etc/fstab' });
    await f.copy(x, ['Documents']);
    expect(invoke).toHaveBeenLastCalledWith('fs_transfer', { from: 'systeme:/etc/fstab', dir: 'Documents', name: 'fstab', cut: false });
    invoke.mockClear();
    await expect(f.remove(x)).rejects.toMatchObject({ code: 'denied' });
    await expect(f.writeText(x, '')).rejects.toMatchObject({ code: 'denied' });
    expect(invoke).not.toHaveBeenCalled();
    invoke.mockRejectedValue('réservé à l’administrateur');
    await expect(f.list(['systeme:', 'root'])).rejects.toMatchObject({ code: 'denied' });
  });
});
