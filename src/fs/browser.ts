import { store } from '../core/store';
import { emit } from '../core/bus';
import { DEF, copyName, dir, getNode, uniq, walk, type DirNode, type FNode, type FileNode } from './tree';
import { newId, openIdb, type Data, type FsStore } from './idb';
import { FsError, b64ToBytes, bytesToB64, isImageName, mimeOf, sameOrInside, type Entry, type FileSystem, type Path, type Place, type TextHit, type TrashBin, type TrashItem } from './types';
import { isTextName } from './textNames';
import { decoderTexte, nomRefuse, passage, plier } from './texte';

/** Nom d'un nouvel élément : mêmes règles que sur le disque (pas de / : ? …). */
const valide = (nom: string) => { const r = nomRefuse(nom); if (r) throw new FsError('invalid', r); };

const TRASH = 'Corbeille';
/** Appelé avec le contenu d'un fichier sur le point d'être remplacé, et sa date (versions précédentes). */
let remplace: ((p: Path, d: Data, quand: number) => Promise<void>) | null = null;
export const surRemplacement = (f: typeof remplace): void => { remplace = f; };
const entry = (name: string, n: FNode): Entry => ({ name, dir: n.t === 'dir', image: n.t === 'img' });
/** Origine des éléments de la corbeille, par nom dans le dossier « Corbeille » (clé « trashinfo »). */
type TrashInfo = Record<string, { name: string; origin: Path; at: number }>;
const sizeOf = (n: FNode): number => n.t === 'dir' ? 0 : n.r ? n.s ?? 0 : n.t === 'txt' ? new TextEncoder().encode(n.c).length : Math.floor((n.c.length - n.c.indexOf(',') - 1) * 3 / 4);
const splitExt = (name: string, isDir: boolean): [string, string] => { const dot = name.lastIndexOf('.'); return dot > 0 && !isDir ? [name.slice(0, dot), name.slice(dot)] : [name, '']; };

/** Textes plus courts gardés dans l'arbre ; le reste est rangé à part (quand IndexedDB est disponible). */
const INLINE = 2000;
/** Identifiants des contenus rangés à part, sous un nœud. */
function refs(n: FNode, acc: string[] = []): string[] {
  if (n.t === 'dir') Object.values(n.c).forEach(x => refs(x, acc)); else if (n.r) acc.push(n.r);
  return acc;
}

/**
 * Système de fichiers du mode navigateur : un arbre JSON et, à part, le contenu des fichiers.
 * Avec `idb`, tout est dans IndexedDB (voir openBrowserFS) ; sinon l'arbre complet est dans le localStorage
 * (« lumen.fs », format d'origine, quelques Mo au plus).
 * La corbeille est un dossier « Corbeille » à la racine, créé à la première suppression.
 */
export function createBrowserFS(idb?: { store: FsStore; root: DirNode }): FileSystem {
  let root: DirNode = idb?.root ?? (() => { const f = store.get<DirNode | null>('fs', null); return f && f.t === 'dir' ? f : DEF(); })();
  /** Contenus pas encore écrits (ou que le stockage plein a refusés) : gardés pour la session. */
  const mem = new Map<string, Data>();

  /** Contenu d'un fichier : texte ou octets. */
  const load = async (n: FileNode): Promise<Data> => {
    if (n.r) {
      const d = mem.get(n.r) ?? await idb!.store.get(n.r);
      if (d === undefined) throw new FsError('not-found', 'contenu perdu');
      return d;
    }
    return n.t === 'txt' ? n.c : b64ToBytes(n.t === 'img' ? n.c.slice(n.c.indexOf(',') + 1) : n.c);
  };
  /** Nœud d'un nouveau contenu ; un grand contenu part dans `mem` puis dans IndexedDB (commit). */
  const leaf = (name: string, data: Data): FileNode => {
    const t = typeof data === 'string' ? 'txt' : isImageName(name) ? 'img' : 'bin', m = Date.now();
    if (idb && (typeof data !== 'string' || data.length > INLINE)) {
      const r = newId(); mem.set(r, data);
      return { t, c: '', r, s: typeof data === 'string' ? new TextEncoder().encode(data).length : data.length, m };
    }
    return { t, c: typeof data === 'string' ? data : t === 'img' ? `data:${mimeOf(name)};base64,${bytesToB64(data)}` : bytesToB64(data), m };
  };
  const clone = async (n: FNode, name: string): Promise<FNode> => {
    if (n.t !== 'dir') return n.r ? leaf(name, await load(n)) : { ...n, m: Date.now() };
    const d = dir();
    for (const [k, x] of Object.entries(n.c)) d.c[k] = await clone(x, k);
    return d;
  };
  // Autre onglet : il recharge l'arbre après chaque enregistrement.
  const chan = idb && typeof BroadcastChannel !== 'undefined' ? new BroadcastChannel('lumen-fs') : null;
  if (chan) chan.onmessage = async () => { const r = await idb!.store.load().catch(() => null); if (r) { root = r; emit('fs:changed'); } };

  const get = (p: Path) => getNode(root, p);
  const getDir = (p: Path): DirNode => {
    const n = get(p);
    if (!n) throw new FsError('not-found', p.join('/'));
    if (n.t !== 'dir') throw new FsError('not-dir', p.join('/'));
    return n;
  };
  const parentOf = (p: Path): [DirNode, string] => {
    if (!p.length) throw new FsError('denied');
    return [getDir(p.slice(0, -1)), p.at(-1)!];
  };
  /** Enregistre et prévient. L'arbre en mémoire est gardé même si le stockage est plein. `gone` : nœuds remplacés ou supprimés. */
  const commit = async (...gone: FNode[]): Promise<void> => {
    emit('fs:changed');
    if (!idb) { if (!store.set('fs', root)) throw new FsError('full'); return; }
    const S = idb.store, old = gone.flatMap(n => refs(n));
    old.forEach(id => mem.delete(id));
    // Les contenus d'abord, puis l'arbre qui les cite, puis le ménage : une coupure ne laisse jamais un fichier vide.
    const save = async () => { for (const [id, data] of [...mem]) { await S.put(id, data); mem.delete(id); } await S.save(root); };
    const clean = async () => { if (old.length) await S.del(old).catch(() => { /* repris au prochain démarrage */ }); };
    try { await save(); await clean(); }
    catch {
      // Stockage plein : la place des fichiers supprimés est libérée, puis on réessaie.
      try { await S.save(root); await clean(); await save(); } catch { throw new FsError('full'); }
    }
    chan?.postMessage('maj');
  };
  const put = (p: Path, n: FNode): Promise<void> => {
    const [d, name] = parentOf(p), ex = d.c[name];
    // Jamais un fichier à la place d'un dossier : tout son contenu serait perdu.
    if (ex?.t === 'dir') return Promise.reject(new FsError('exists', name));
    const avant = remplace && ex ? load(ex).catch(() => null) : null;
    d.c[name] = n;
    // L'ancien contenu est lu avant que l'enregistrement ne l'efface.
    return avant ? avant.then(async c => { if (c !== null) await remplace?.(p, c, ex.m ?? 0).catch(() => { /* place manquante */ }); return commit(ex); }) : commit(...(ex ? [ex] : []));
  };
  let info: TrashInfo = store.get<TrashInfo>('trashinfo', {});
  if (!info || typeof info !== 'object') info = {};
  const saveInfo = () => { store.set('trashinfo', info); };
  const trashDir = (): DirNode | null => { const t = root.c[TRASH]; return t && t.t === 'dir' ? t : null; };

  const bin: TrashBin = {
    async canList() { return true; },
    async list(): Promise<TrashItem[]> {
      const t = trashDir();
      if (!t) return [];
      return Object.entries(t.c).map(([k, n]) => {
        const i = info[k];
        return { id: k, name: i?.name ?? k, origin: i?.origin ?? [], deletedAt: i?.at ?? 0, dir: n.t === 'dir', size: sizeOf(n) };
      });
    },
    async restore(ids) {
      const t = trashDir(); if (!t) return;
      for (const id of ids) {
        const n = t.c[id]; if (!n) continue;
        const i = info[id], origin = i?.origin ?? [];
        // Dossier d'origine recréé s'il a disparu ; jamais dans la corbeille elle-même.
        let d = root;
        for (const s of origin[0] === TRASH ? [] : origin) {
          const c = d.c[s];
          if (c && c.t !== 'dir') { d = root; break; }
          if (!c) d.c[s] = dir();
          d = d.c[s] as DirNode;
        }
        const [base, ext] = splitExt(i?.name ?? id, n.t === 'dir');
        d.c[uniq(d, base, ext)] = n;
        delete t.c[id]; delete info[id];
      }
      saveInfo(); await commit();
    },
    async purge(ids) {
      const t = trashDir(); if (!t) return;
      const gone = ids.map(id => t.c[id]).filter(Boolean);
      for (const id of ids) { delete t.c[id]; delete info[id]; }
      saveInfo(); await commit(...gone);
    },
    async empty() {
      const t = trashDir(); if (!t) return;
      const gone = Object.values(t.c);
      t.c = {}; info = {}; saveInfo(); await commit(...gone);
    }
  };

  return {
    kind: 'browser',
    label: 'Local, dans ce navigateur',
    special: { desktop: ['Bureau'], documents: ['Documents'], pictures: ['Images'] },
    trash: [TRASH],
    bin,
    async places(): Promise<Place[]> { return Object.keys(root.c).map(k => ({ path: [k], label: k })); },
    async stat(p) { const n = get(p); return n ? entry(p.at(-1) ?? '', n) : null; },
    async list(p) { const d = getDir(p); return Object.entries(d.c).map(([k, n]) => entry(k, n)); },
    async details(p) {
      return Object.fromEntries(Object.entries(getDir(p).c).map(([k, n]) => [k, { size: sizeOf(n), mtime: n.m ?? 0 }]));
    },
    async measure(p) {
      const n = get(p); if (!n) throw new FsError('not-found', p.join('/'));
      const m = { taille: 0, fichiers: 0, dossiers: 0, cree: 0, modifie: n.m ?? 0, partiel: false };
      const voir = (x: FNode) => { if (x.t === 'dir') Object.values(x.c).forEach(y => { if (y.t === 'dir') m.dossiers++; voir(y); }); else { m.fichiers++; m.taille += sizeOf(x); } };
      voir(n);
      return m;
    },
    async readText(p) {
      const n = get(p); if (!n) throw new FsError('not-found');
      return n.t === 'txt' ? await load(n) as string : '';
    },
    async readImage(p) {
      const n = get(p);
      if (!n || n.t !== 'img') return '';
      if (n.r) return `data:${mimeOf(p.at(-1)!)};base64,${bytesToB64(await load(n) as Uint8Array)}`;
      return /^data:image\//.test(n.c) ? n.c : '';
    },
    async writeText(p, text) {
      const [d, name] = parentOf(p);
      if (d.c[name]?.t !== 'txt') valide(name);
      await put(p, { ...leaf(name, text), t: 'txt' } as FileNode);
    },
    async writeImage(p, dataURL) {
      await put(p, idb ? { ...leaf(p.at(-1)!, b64ToBytes(dataURL.slice(dataURL.indexOf(',') + 1))), t: 'img' } as FileNode : { t: 'img', c: dataURL, m: Date.now() });
    },
    async readBytes(p) {
      const n = get(p); if (!n) throw new FsError('not-found', p.join('/'));
      if (n.t === 'dir') throw new FsError('not-dir', p.join('/'));
      const d = await load(n);
      return typeof d === 'string' ? new TextEncoder().encode(d) : d;
    },
    async writeBytes(p, data) {
      // Texte et images gardent leur forme lisible par le Bloc-notes et la Visionneuse.
      const name = p.at(-1)!;
      await put(p, leaf(name, isTextName(name) && !isImageName(name) ? decoderTexte(data) : data));
    },
    async mediaURL(p) {
      return URL.createObjectURL(new Blob([(await this.readBytes(p)) as BlobPart], { type: mimeOf(p.at(-1)!) }));
    },
    mediaClose: url => URL.revokeObjectURL(url),
    async mkdir(p) {
      const [d, name] = parentOf(p);
      valide(name);
      if (d.c[name]) throw new FsError('exists', name);
      d.c[name] = { ...dir(), m: Date.now() }; await commit();
    },
    async rename(p, name) {
      const [d, old] = parentOf(p);
      if (name === old) return;
      valide(name);
      if (!d.c[old]) throw new FsError('not-found', old);
      if (d.c[name]) throw new FsError('exists', name);
      d.c[name] = d.c[old]; delete d.c[old]; await commit();
    },
    async copy(p, to, o) {
      const [d, name] = parentOf(p), dest = getDir(to);
      const n = d.c[name];
      if (!n) throw new FsError('not-found', name);
      if (n.t === 'dir' && sameOrInside(to, p)) throw new FsError('denied', name);
      const c = await clone(n, name), nn = copyName(Object.keys(dest.c), o?.nom ?? name);
      if (o?.signal?.aborted) throw new FsError('cancel');
      dest.c[nn] = c; await commit();
      return nn;
    },
    async move(p, to, o) {
      const [d, name] = parentOf(p), dest = getDir(to);
      if (!d.c[name]) throw new FsError('not-found', name);
      if (dest === d) return;
      if (sameOrInside(to, p)) throw new FsError('denied', name);
      const nv = o?.nom ?? name;
      if (dest.c[nv]) throw new FsError('exists', nv);
      dest.c[nv] = d.c[name]; delete d.c[name]; await commit();
    },
    async remove(p) {
      const [d, name] = parentOf(p);
      if (!d.c[name]) throw new FsError('not-found', name);
      const n = d.c[name];
      delete d.c[name];
      if (sameOrInside(p, [TRASH])) { if (p.length === 2) { delete info[name]; saveInfo(); } await commit(n); return 'deleted'; }
      if (!root.c[TRASH] || root.c[TRASH].t !== 'dir') root.c[TRASH] = dir();
      const t = root.c[TRASH] as DirNode, [base, ext] = splitExt(name, n.t === 'dir'), k = uniq(t, base, ext);
      t.c[k] = n;
      info[k] = { name, origin: p.slice(0, -1), at: Date.now() }; saveInfo();
      await commit();
      return 'trash';
    },
    async search(q, limit, from = []) {
      const s = plier(q);
      return walk(getDir(from), from, []).filter(p => plier(p.at(-1)!).includes(s)).slice(0, limit);
    },
    async searchText(q, limit) {
      const out: TextHit[] = [];
      for (const p of walk(root, [], [])) {
        if (out.length >= limit) break;
        const n = p[0] === TRASH ? null : get(p);
        if (!n || n.t === 'dir' || !/\./.test(p.at(-1)!) || !isTextName(p.at(-1)!)) continue;
        const x = passage(p, await (n.t === 'txt' ? load(n) as Promise<string> : Promise.resolve('')).catch(() => ''), q);
        if (x) out.push(x);
      }
      return out;
    },
    async reset() { const old = root; root = DEF(); info = {}; saveInfo(); await commit(old); }
  };
}

/** Retire les fichiers dont le contenu n'a jamais pu être enregistré (stockage plein, déjà signalé à ce moment-là). */
function prune(n: DirNode, have: Set<string>): void {
  for (const [k, x] of Object.entries(n.c)) if (x.t === 'dir') prune(x, have); else if (x.r && !have.has(x.r)) delete n.c[k];
}

/** Déplace les grands contenus d'un arbre du localStorage vers IndexedDB. */
export async function externalize(n: DirNode, S: FsStore): Promise<void> {
  for (const x of Object.values(n.c)) {
    if (x.t === 'dir') { await externalize(x, S); continue; }
    if (x.r || (x.t === 'txt' && x.c.length <= INLINE)) continue;
    const data: Data = x.t === 'txt' ? x.c : b64ToBytes(x.t === 'img' ? x.c.slice(x.c.indexOf(',') + 1) : x.c), id = newId();
    await S.put(id, data);
    x.s = sizeOf(x); x.r = id; x.c = '';
  }
}

/**
 * Fichiers du site dans IndexedDB (bien plus de place que le localStorage). Au premier passage, les fichiers du
 * localStorage y sont repris ; ils n'en sont retirés qu'une fois tout enregistré. Sans IndexedDB, rien ne change.
 */
export async function openBrowserFS(open: () => Promise<FsStore> = openIdb): Promise<FileSystem> {
  let S: FsStore, root: DirNode | null, keys: string[];
  try {
    S = await open();
    root = await S.load();
    if (!root) {
      const old = store.get<DirNode | null>('fs', null);
      root = old && old.t === 'dir' ? old : DEF();
      await externalize(root, S);
      await S.save(root);
      store.remove('fs');
    }
    keys = await S.keys();
  } catch { return createBrowserFS(); }
  prune(root, new Set(keys));
  const f = createBrowserFS({ store: S, root });
  // Contenus que plus aucun fichier ne cite (onglet fermé en pleine écriture) ; pas ceux d'aujourd'hui, peut-être en cours d'écriture ailleurs.
  const used = new Set(refs(root)), limit = Date.now() - 86_400_000;
  S.del(keys.filter(k => !used.has(k) && parseInt(k, 36) < limit)).catch(() => { /* prochain démarrage */ });
  return f;
}
