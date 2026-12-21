import { BaseDirectory, copyFile, exists, mkdir as fsMkdir, readDir, readFile, rename as fsRename, stat as fsStat, writeFile, writeTextFile } from '@tauri-apps/plugin-fs';
import { audioDir, desktopDir, documentDir, downloadDir, homeDir, pictureDir } from '@tauri-apps/api/path';
import { convertFileSrc, invoke } from '@tauri-apps/api/core';
import { decoderTexte, nomRefuse, plier } from './texte';
import { emit } from '../core/bus';
import { copyName } from './tree';
import { FsError, isImageName, mimeOf, sameOrInside, type Entry, type FileSystem, type Path, type Place, type TrashBin, type TrashItem } from './types';

const Home = { baseDir: BaseDirectory.Home };
/** Dossiers ignorés par la recherche (lourds ou techniques). */
const SKIP = new Set(['node_modules', 'Library', 'AppData', 'target']);

const rel = (p: Path): string => p.join('/');
const hidden = (n: string): boolean => n.startsWith('.');
const toEntry = (name: string, isDir: boolean): Entry => ({ name, dir: isDir, image: !isDir && isImageName(name) });

/** Chemin absolu → chemin relatif au dossier personnel, ou null s'il est ailleurs. */
export function relativeToHome(home: string, abs: string): Path | null {
  const norm = (s: string) => s.replace(/\\/g, '/').replace(/\/+$/, '');
  const h = norm(home), a = norm(abs);
  if (a === h) return [];
  if (!a.toLowerCase().startsWith(h.toLowerCase() + '/')) return null;
  return a.slice(h.length + 1).split('/').filter(Boolean);
}

function dataURLToBytes(u: string): Uint8Array {
  const b64 = u.slice(u.indexOf(',') + 1), bin = atob(b64), out = new Uint8Array(bin.length);
  for (let i = 0; i < bin.length; i++) out[i] = bin.charCodeAt(i);
  return out;
}
function bytesToDataURL(bytes: Uint8Array, mime: string): string {
  let bin = '';
  for (let i = 0; i < bytes.length; i += 0x8000) bin += String.fromCharCode(...bytes.subarray(i, i + 0x8000));
  return `data:${mime};base64,${btoa(bin)}`;
}

/** Traduit les erreurs du plugin (texte) en FsError. */
function wrap(e: unknown): FsError {
  if (e instanceof FsError) return e;
  const m = String(e);
  if (/not allowed|forbidden|denied|scope/i.test(m)) return new FsError('denied', m);
  if (/not found|no such file|cannot find/i.test(m)) return new FsError('not-found', m);
  return new FsError('denied', m);
}
const guard = async <T>(f: () => Promise<T>): Promise<T> => { try { return await f(); } catch (e) { throw wrap(e); } };

/**
 * Vrais fichiers de l'ordinateur, limités au dossier personnel (portée fixée dans src-tauri/capabilities).
 * Les fichiers et dossiers cachés (nom commençant par un point) ne sont ni listés ni accessibles.
 * La suppression passe par la corbeille du système (commande Rust move_to_trash) ; si elle échoue, rien n'est supprimé.
 */
export async function createTauriFS(): Promise<FileSystem> {
  const home = await homeDir();
  const at = async (get: () => Promise<string>, fallback: string): Promise<Path> => {
    try { return relativeToHome(home, await get()) ?? [fallback]; } catch { return [fallback]; }
  };
  const [desktop, documents, pictures, downloads, music] = await Promise.all([
    at(desktopDir, 'Desktop'), at(documentDir, 'Documents'), at(pictureDir, 'Pictures'), at(downloadDir, 'Downloads'), at(audioDir, 'Music')
  ]);
  const changed = () => emit('fs:changed');
  const has = (p: Path) => exists(rel(p), Home).catch(() => false);
  const check = (p: Path) => { if (p.some(hidden)) throw new FsError('denied', 'fichier caché'); };
  /** Nom d'un nouvel élément : refusé s'il contient un caractère interdit (/, :, ?…). */
  const nouveau = (nom: string | undefined) => { const r = nom === undefined ? null : nomRefuse(nom); if (r) throw new FsError('invalid', r); };

  /** Corbeille du système (Linux, Windows) : seulement les éléments venus du dossier personnel. */
  const sys = <T>(cmd: string, args?: Record<string, unknown>) => invoke<T>(cmd, args).catch(e => { throw /existe déjà/.test(String(e)) ? new FsError('exists', String(e).replace(/^existe déjà : /, '')) : new FsError('denied', String(e)); });
  let canList: Promise<boolean> | null = null;
  const bin: TrashBin = {
    canList: () => (canList ??= invoke<boolean>('trash_can_list').catch(() => false)),
    list: () => sys<TrashItem[]>('trash_list'),
    restore: async ids => { try { await sys('trash_restore', { ids }); } finally { changed(); } },
    purge: async ids => { await sys('trash_purge', { ids }); changed(); },
    empty: async () => { await sys('trash_empty'); changed(); }
  };

  const self: FileSystem = {
    kind: 'tauri',
    label: 'Dossier personnel de l’ordinateur',
    special: { desktop, documents, pictures },
    trash: null,
    bin,
    async places(): Promise<Place[]> {
      const all: Place[] = [
        { path: [], label: 'Dossier personnel' }, { path: desktop, label: 'Bureau' }, { path: documents, label: 'Documents' },
        { path: pictures, label: 'Images' }, { path: music, label: 'Musique' }, { path: downloads, label: 'Téléchargements' }
      ];
      const ok = await Promise.all(all.map(p => p.path.length ? has(p.path) : true));
      return all.filter((_, i) => ok[i]);
    },
    async stat(p) {
      if (!p.length) return toEntry('', true);
      if (p.some(hidden)) return null;
      try { const s = await fsStat(rel(p), Home); return toEntry(p.at(-1)!, s.isDirectory); } catch { return null; }
    },
    list: p => guard(async () => {
      check(p);
      const s = p.length ? await fsStat(rel(p), Home) : null;
      if (s && !s.isDirectory) throw new FsError('not-dir', rel(p));
      return (await readDir(rel(p), Home)).filter(e => !hidden(e.name)).map(e => toEntry(e.name, e.isDirectory));
    }),
    // Texte lu octet par octet : UTF-8, UTF-16 ou ancien encodage Windows, sans « � » à la place des accents.
    readText: p => guard(async () => { check(p); return decoderTexte(await readFile(rel(p), Home)); }),
    readImage: p => guard(async () => {
      check(p);
      return bytesToDataURL(await readFile(rel(p), Home), mimeOf(p.at(-1)!));
    }),
    writeText: (p, text) => guard(async () => { check(p); if (!(await has(p))) nouveau(p.at(-1)); await writeTextFile(rel(p), text, Home); changed(); }),
    writeImage: (p, u) => guard(async () => { check(p); await writeFile(rel(p), dataURLToBytes(u), Home); changed(); }),
    readBytes: p => guard(() => { check(p); return readFile(rel(p), Home); }),
    writeBytes: (p, data) => guard(async () => { check(p); await writeFile(rel(p), data, Home); changed(); }),
    // Lecture en continu par le protocole « asset » (portée : dossier personnel, fichiers cachés exclus).
    mediaURL: async p => { check(p); return convertFileSrc(`${home.replace(/[\\/]+$/, '')}/${rel(p)}`); },
    mkdir: p => guard(async () => {
      check(p); nouveau(p.at(-1));
      if (await has(p)) throw new FsError('exists', p.at(-1));
      await fsMkdir(rel(p), Home); changed();
    }),
    rename: (p, name) => guard(async () => {
      check(p); check([name]); nouveau(name);
      if (name === p.at(-1)) return;
      const to = [...p.slice(0, -1), name];
      if (await has(to)) throw new FsError('exists', name);
      await fsRename(rel(p), rel(to), { oldPathBaseDir: BaseDirectory.Home, newPathBaseDir: BaseDirectory.Home }); changed();
    }),
    copy: (p, dir) => guard(async () => {
      check(p); check(dir);
      if (!p.length) throw new FsError('denied');
      const st = await fsStat(rel(p), Home);
      if (st.isDirectory && sameOrInside(dir, p)) throw new FsError('denied', p.at(-1));
      const names = (await readDir(rel(dir), Home)).map(e => e.name);
      const nn = copyName(names, p.at(-1)!);
      // Copie récursive bornée : au plus 5000 éléments, fichiers cachés ignorés.
      let budget = 5000;
      const rec = async (from: Path, to: Path, isDir: boolean): Promise<void> => {
        if (--budget < 0) throw new FsError('full', 'trop d’éléments à copier');
        if (!isDir) { await copyFile(rel(from), rel(to), { fromPathBaseDir: BaseDirectory.Home, toPathBaseDir: BaseDirectory.Home }); return; }
        await fsMkdir(rel(to), Home);
        for (const e of await readDir(rel(from), Home)) {
          if (hidden(e.name) || e.isSymlink) continue;
          await rec([...from, e.name], [...to, e.name], e.isDirectory);
        }
      };
      await rec(p, [...dir, nn], st.isDirectory);
      changed();
      return nn;
    }),
    move: (p, dir) => guard(async () => {
      check(p); check(dir);
      if (!p.length) throw new FsError('denied');
      if (sameOrInside(dir, p)) throw new FsError('denied', p.at(-1));
      if (dir.join('/') === p.slice(0, -1).join('/')) return;
      const to = [...dir, p.at(-1)!];
      if (await has(to)) throw new FsError('exists', p.at(-1));
      await fsRename(rel(p), rel(to), { oldPathBaseDir: BaseDirectory.Home, newPathBaseDir: BaseDirectory.Home }); changed();
    }),
    remove: p => guard(async () => {
      check(p);
      if (!p.length) throw new FsError('denied');
      await invoke('move_to_trash', { path: rel(p) }); changed();
      return 'trash' as const;
    }),
    async search(q, limit) {
      // Parcours en largeur, borné : 4 niveaux, 1500 dossiers lus au plus.
      const s = plier(q), out: Path[] = [], queue: Path[] = [[]];
      let read = 0;
      while (queue.length && out.length < limit && read < 1500) {
        const d = queue.shift()!;
        read++;
        let items;
        try { items = await readDir(rel(d), Home); } catch { continue; }
        for (const e of items) {
          if (hidden(e.name)) continue;
          const p = [...d, e.name];
          if (plier(e.name).includes(s)) { out.push(p); if (out.length >= limit) break; }
          if (e.isDirectory && !e.isSymlink && p.length < 4 && !SKIP.has(e.name)) queue.push(p);
        }
      }
      return out;
    }
  };
  return self;
}
