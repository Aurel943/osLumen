import { BaseDirectory, exists, mkdir as fsMkdir, readDir, readFile, rename as fsRename, stat as fsStat } from '@tauri-apps/plugin-fs';
import { audioDir, desktopDir, documentDir, downloadDir, homeDir, pictureDir, videoDir } from '@tauri-apps/api/path';
import { invoke } from '@tauri-apps/api/core';
import { decoderTexte, nomRefuse, plier } from './texte';
import { emit } from '../core/bus';
import { copyName } from './tree';
import { onDisk, onNet, roots, segLabel } from './disks';
import { avecSysteme, placesSysteme, type Element } from './systeme';
import { FsError, isImageName, mimeOf, sameOrInside, type Entry, type Avance, type FileSystem, type Mesure, type Options, type Path, type Place, type TrashBin, type TrashItem } from './types';

const Home = { baseDir: BaseDirectory.Home };
/** Dossiers ignorés par la recherche (lourds ou techniques). */
const SKIP = new Set(['node_modules', 'Library', 'AppData', 'target']);

const rel = (p: Path): string => p.join('/');
/** Chemin et options pour le plugin : relatif au dossier personnel, ou absolu sur un disque externe branché. */
function loc(p: Path): [string, typeof Home | undefined] {
  if (!onDisk(p)) return [rel(p), Home];
  const root = roots.get(p[0]);
  if (!root) throw new FsError('not-found', 'disque débranché');
  return [[root, ...p.slice(1)].join('/'), undefined];
}
const pair = (a: Path, b: Path): [string, string, { fromPathBaseDir?: BaseDirectory; toPathBaseDir?: BaseDirectory; oldPathBaseDir?: BaseDirectory; newPathBaseDir?: BaseDirectory }] => {
  const [x, ox] = loc(a), [y, oy] = loc(b);
  return [x, y, { fromPathBaseDir: ox?.baseDir, toPathBaseDir: oy?.baseDir, oldPathBaseDir: ox?.baseDir, newPathBaseDir: oy?.baseDir }];
};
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

/** Enregistre un fichier d'un seul coup : l'ancien contenu reste intact tant que le nouveau n'est pas entier sur le disque. */
const ecrire = async (p: Path, data: Uint8Array): Promise<void> => { loc(p); await invoke('fs_write', data, { headers: { path: encodeURIComponent(rel(p)) } }); };

/** Traduit les erreurs du plugin (texte) en FsError. */
function wrap(e: unknown): FsError {
  if (e instanceof FsError) return e;
  const m = String(e);
  if (/not allowed|forbidden|denied|scope/i.test(m)) return new FsError('denied', m);
  if (/trop gros pour être ouvert/.test(m)) return new FsError('big');
  if (/n’est pas un dossier/.test(m)) return new FsError('not-dir');
  if (/copie annulée/.test(m)) return new FsError('cancel');
  if (/existe déjà/.test(m)) return new FsError('exists');
  if (/plus assez de place|no space left/i.test(m)) return new FsError('full');
  if (/not found|no such file|cannot find|introuvable|débranché/i.test(m)) return new FsError('not-found', m);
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
  const [desktop, documents, pictures, downloads, music, videos] = await Promise.all([
    at(desktopDir, 'Desktop'), at(documentDir, 'Documents'), at(pictureDir, 'Pictures'), at(downloadDir, 'Downloads'), at(audioDir, 'Music'), at(videoDir, 'Videos')
  ]);
  const changed = () => emit('fs:changed');
  const has = async (p: Path) => { try { return await exists(...loc(p)); } catch { return false; } };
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

  /** Copie en cours (numéro → avancement) : la commande Rust les annonce toutes dans le même événement. */
  const copies = new Map<number, (a: Avance) => void>();
  let numero = 0, ecoute: Promise<unknown> | null = null;
  const transfer = async (p: Path, dir: Path, name: string, cut: boolean, o?: Options) => {
    const args = { from: rel(p), dir: rel(dir), name, cut };
    const dire = (n: unknown) => { if (typeof n === 'number' && n) o?.laisses?.(n); };
    if (!o?.avance && !o?.signal) { dire(await invoke('fs_transfer', args)); return; }
    ecoute ??= import('@tauri-apps/api/event').then(({ listen }) => listen<Avance & { id: number }>('lumen:copie', e => copies.get(e.payload.id)?.(e.payload)));
    await ecoute.catch(() => { /* sans avancement, la copie se fait quand même */ });
    if (o.signal?.aborted) throw new FsError('cancel');
    const id = ++numero, arreter = () => { void invoke('fs_transfer_stop', { id }).catch(() => { /* déjà finie */ }); };
    if (o.avance) copies.set(id, o.avance);
    o.signal?.addEventListener('abort', arreter);
    try { dire(await invoke('fs_transfer', { ...args, id })); }
    finally { copies.delete(id); o.signal?.removeEventListener('abort', arreter); }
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
        { path: pictures, label: 'Images' }, { path: music, label: 'Musique' }, { path: videos, label: 'Vidéos' }, { path: downloads, label: 'Téléchargements' }
      ];
      const ok = await Promise.all(all.map(p => p.path.length ? has(p.path) : true));
      return [...all.filter((_, i) => ok[i]), ...[...roots.keys()].map(k => ({ path: [k], label: segLabel(k), disk: true }))];
    },
    async stat(p) {
      if (!p.length) return toEntry('', true);
      if (onDisk(p) && p.length === 1) return roots.has(p[0]) ? toEntry(p[0], true) : null;
      if (p.some(hidden)) return null;
      try { const s = await fsStat(...loc(p)); return toEntry(p.at(-1)!, s.isDirectory); } catch { return null; }
    },
    list: p => guard(async () => {
      check(p);
      const s = p.length ? await fsStat(...loc(p)) : null;
      if (s && !s.isDirectory) throw new FsError('not-dir', rel(p));
      return (await readDir(...loc(p))).filter(e => !hidden(e.name)).map(e => toEntry(e.name, e.isDirectory));
    }),
    details: p => guard(async () => {
      check(p);
      return Object.fromEntries((await invoke<{ name: string; size: number; mtime: number }[]>('dir_details', { path: rel(p) })).map(d => [d.name, { size: d.size, mtime: d.mtime }]));
    }),
    measure: p => guard(() => { check(p); return invoke<Mesure>('fs_mesure', { path: rel(p) }); }),
    // Texte lu octet par octet : UTF-8, UTF-16 ou ancien encodage Windows, sans « � » à la place des accents.
    readText: p => guard(async () => { check(p); return decoderTexte(await readFile(...loc(p))); }),
    readImage: p => guard(async () => {
      check(p);
      return bytesToDataURL(await readFile(...loc(p)), mimeOf(p.at(-1)!));
    }),
    writeText: (p, text) => guard(async () => { check(p); if (!(await has(p))) nouveau(p.at(-1)); await ecrire(p, new TextEncoder().encode(text)); changed(); }),
    writeImage: (p, u) => guard(async () => { check(p); await ecrire(p, dataURLToBytes(u)); changed(); }),
    readBytes: p => guard(() => { check(p); return readFile(...loc(p)); }),
    writeBytes: (p, data) => guard(async () => { check(p); await ecrire(p, data); changed(); }),
    // Par le petit serveur local à jeton : les adresses « asset: » de Tauri sont coupées.
    // Le contenu est donc servi morceau par morceau par un petit serveur de cet ordinateur (media_srv.rs) : aucune limite de taille.
    mediaURL: p => guard(async () => { check(p); loc(p); return invoke<string>('media_open', { path: rel(p) }); }),
    mediaClose: url => { invoke('media_close', { url }).catch(() => { /* Lumen se ferme */ }); },
    mkdir: p => guard(async () => {
      check(p); nouveau(p.at(-1));
      if (await has(p)) throw new FsError('exists', p.at(-1));
      await fsMkdir(...loc(p)); changed();
    }),
    rename: (p, name) => guard(async () => {
      check(p); check([name]); nouveau(name);
      if (name === p.at(-1)) return;
      const to = [...p.slice(0, -1), name];
      if (await has(to)) {
        // Sur une clé USB, « photo.jpg » répond aussi au nom « Photo.jpg » : la commande Rust sait si c'est le même fichier.
        if (name.toLowerCase() !== p.at(-1)!.toLowerCase()) throw new FsError('exists', name);
        await transfer(p, p.slice(0, -1), name, true);
      } else await fsRename(...pair(p, to));
      changed();
    }),
    copy: (p, dir, o) => guard(async () => {
      check(p); check(dir);
      if (!p.length || (onDisk(p) && p.length === 1)) throw new FsError('denied');
      const st = await fsStat(...loc(p));
      if (st.isDirectory && sameOrInside(dir, p)) throw new FsError('denied', p.at(-1));
      const names = (await readDir(...loc(dir))).map(e => e.name);
      const nn = copyName(names, o?.nom ?? p.at(-1)!);
      await transfer(p, dir, nn, false, o);
      changed();
      return nn;
    }),
    move: (p, dir, o) => guard(async () => {
      check(p); check(dir);
      if (!p.length || (onDisk(p) && p.length === 1)) throw new FsError('denied');
      if (sameOrInside(dir, p)) throw new FsError('denied', p.at(-1));
      if (dir.join('/') === p.slice(0, -1).join('/')) return;
      const nv = o?.nom ?? p.at(-1)!, to = [...dir, nv];
      if (await has(to)) throw new FsError('exists', nv);
      // Sur le même disque, un simple changement de place ; sinon copie complète, puis l'original est retiré (commande Rust).
      await transfer(p, dir, nv, true, o);
      changed();
    }),
    remove: p => guard(async () => {
      check(p);
      if (!p.length || (onDisk(p) && p.length === 1)) throw new FsError('denied');
      if (onNet(p)) { await invoke('share_remove', { path: rel(p) }); changed(); return 'deleted' as const; }
      await invoke('move_to_trash', { path: rel(p) }); changed();
      return 'trash' as const;
    }),
    removeForGood: p => guard(async () => {
      check(p);
      if (!p.length || (onDisk(p) && p.length === 1)) throw new FsError('denied');
      await invoke('fs_remove_definitif', { path: rel(p) }); changed();
    }),
    async search(q, limit, from) {
      // Parcours en largeur, borné : 4 niveaux (12 dans un dossier choisi), 1500 dossiers lus au plus.
      const s = plier(q), out: Path[] = [], start = from ?? [], depth = start.length + (from ? 12 : 4), queue: Path[] = [start];
      let read = 0;
      while (queue.length && out.length < limit && read < 1500) {
        const d = queue.shift()!;
        read++;
        let items;
        try { items = await readDir(...loc(d)); } catch { continue; }
        for (const e of items) {
          if (hidden(e.name)) continue;
          const p = [...d, e.name];
          if (plier(e.name).includes(s)) { out.push(p); if (out.length >= limit) break; }
          if (e.isDirectory && !e.isSymlink && p.length < depth && !SKIP.has(e.name)) queue.push(p);
        }
      }
      return out;
    },
    async searchText(q, limit) {
      const l = await invoke<{ chemin: Path; avant: string; trouve: string; apres: string }[]>('contenu_chercher', { q, limite: limit });
      return l.map(t => ({ path: t.chemin, before: t.avant, hit: t.trouve, after: t.apres }));
    }
  };
  const sysPath = (p: Path) => ({ path: rel(p) });
  return avecSysteme(self, {
    places: placesSysteme(home),
    lister: p => guard(() => invoke<Element[]>('systeme_lister', sysPath(p))),
    voir: p => guard(() => invoke<Element | null>('systeme_voir', sysPath(p))),
    lire: p => guard(async () => new Uint8Array(await invoke<ArrayBuffer>('systeme_lire', sysPath(p)))),
    mesurer: p => guard(() => invoke<Mesure>('fs_mesure', sysPath(p))),
    media: p => guard(() => invoke<string>('media_open', sysPath(p))),
    copier: (p, dir, o) => guard(async () => {
      check(dir);
      const nom = copyName((await readDir(...loc(dir))).map(e => e.name), o.nom);
      await transfer(p, dir, nom, false, o); changed();
      return nom;
    })
  });
}
