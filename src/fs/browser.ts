import { store } from '../core/store';
import { emit } from '../core/bus';
import { DEF, copyName, dir, getNode, txt, uniq, walk, type DirNode, type FNode } from './tree';
import { FsError, b64ToBytes, bytesToB64, isImageName, mimeOf, sameOrInside, type Entry, type FileSystem, type Path, type Place } from './types';
import { isTextName } from './textNames';
import { decoderTexte, nomRefuse, plier } from './texte';

/** Nom d'un nouvel élément : mêmes règles que sur le disque (pas de / : ? …). */
const valide = (nom: string) => { const r = nomRefuse(nom); if (r) throw new FsError('invalid', r); };

const TRASH = 'Corbeille';
const entry = (name: string, n: FNode): Entry => ({ name, dir: n.t === 'dir', image: n.t === 'img' });

/**
 * Système de fichiers du mode navigateur : un arbre JSON dans le localStorage (« lumen.fs », format d'origine).
 * La corbeille est un dossier « Corbeille » à la racine, créé à la première suppression.
 */
export function createBrowserFS(): FileSystem {
  let root: DirNode = (() => { const f = store.get<DirNode | null>('fs', null); return f && f.t === 'dir' ? f : DEF(); })();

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
  /** Enregistre et prévient. L'arbre en mémoire est gardé même si le stockage est plein. */
  const commit = (): void => {
    const ok = store.set('fs', root);
    emit('fs:changed');
    if (!ok) throw new FsError('full');
  };
  const put = (p: Path, n: FNode): void => { const [d, name] = parentOf(p); d.c[name] = n; commit(); };

  return {
    kind: 'browser',
    label: 'Local, dans ce navigateur',
    special: { desktop: ['Bureau'], documents: ['Documents'], pictures: ['Images'] },
    trash: [TRASH],
    async places(): Promise<Place[]> { return Object.keys(root.c).map(k => ({ path: [k], label: k })); },
    async stat(p) { const n = get(p); return n ? entry(p.at(-1) ?? '', n) : null; },
    async list(p) { const d = getDir(p); return Object.entries(d.c).map(([k, n]) => entry(k, n)); },
    async readText(p) {
      const n = get(p); if (!n) throw new FsError('not-found');
      return n.t === 'txt' ? n.c : '';
    },
    async readImage(p) {
      const n = get(p);
      return n && n.t === 'img' && /^data:image\//.test(n.c) ? n.c : '';
    },
    async writeText(p, text) {
      const [d, name] = parentOf(p), ex = d.c[name];
      if (ex && ex.t === 'txt') { ex.c = text; commit(); } else { valide(name); put(p, txt(text)); }
    },
    async writeImage(p, dataURL) { put(p, { t: 'img', c: dataURL }); },
    async readBytes(p) {
      const n = get(p); if (!n) throw new FsError('not-found', p.join('/'));
      if (n.t === 'dir') throw new FsError('not-dir', p.join('/'));
      if (n.t === 'txt') return new TextEncoder().encode(n.c);
      return b64ToBytes(n.t === 'img' ? n.c.slice(n.c.indexOf(',') + 1) : n.c);
    },
    async writeBytes(p, data) {
      // Texte et images gardent leur forme lisible par le Bloc-notes et la Visionneuse.
      const name = p.at(-1)!;
      if (isImageName(name)) put(p, { t: 'img', c: `data:${mimeOf(name)};base64,${bytesToB64(data)}` });
      else if (isTextName(name)) put(p, txt(decoderTexte(data)));
      else put(p, { t: 'bin', c: bytesToB64(data) });
    },
    async mediaURL(p) {
      return URL.createObjectURL(new Blob([(await this.readBytes(p)) as BlobPart], { type: mimeOf(p.at(-1)!) }));
    },
    async mkdir(p) {
      const [d, name] = parentOf(p);
      valide(name);
      if (d.c[name]) throw new FsError('exists', name);
      d.c[name] = dir(); commit();
    },
    async rename(p, name) {
      const [d, old] = parentOf(p);
      if (name === old) return;
      valide(name);
      if (!d.c[old]) throw new FsError('not-found', old);
      if (d.c[name]) throw new FsError('exists', name);
      d.c[name] = d.c[old]; delete d.c[old]; commit();
    },
    async copy(p, to) {
      const [d, name] = parentOf(p), dest = getDir(to);
      const n = d.c[name];
      if (!n) throw new FsError('not-found', name);
      if (n.t === 'dir' && sameOrInside(to, p)) throw new FsError('denied', name);
      const nn = copyName(Object.keys(dest.c), name);
      dest.c[nn] = structuredClone(n); commit();
      return nn;
    },
    async move(p, to) {
      const [d, name] = parentOf(p), dest = getDir(to);
      if (!d.c[name]) throw new FsError('not-found', name);
      if (dest === d) return;
      if (sameOrInside(to, p)) throw new FsError('denied', name);
      if (dest.c[name]) throw new FsError('exists', name);
      dest.c[name] = d.c[name]; delete d.c[name]; commit();
    },
    async remove(p) {
      const [d, name] = parentOf(p);
      if (!d.c[name]) throw new FsError('not-found', name);
      const n = d.c[name];
      delete d.c[name];
      if (sameOrInside(p, [TRASH])) { commit(); return 'deleted'; }
      if (!root.c[TRASH] || root.c[TRASH].t !== 'dir') root.c[TRASH] = dir();
      const t = root.c[TRASH] as DirNode, dot = name.lastIndexOf('.');
      const [base, ext] = dot > 0 && n.t !== 'dir' ? [name.slice(0, dot), name.slice(dot)] : [name, ''];
      t.c[uniq(t, base, ext)] = n;
      commit();
      return 'trash';
    },
    async search(q, limit) {
      const s = plier(q);
      return walk(root, [], []).filter(p => plier(p.at(-1)!).includes(s)).slice(0, limit);
    },
    async reset() { root = DEF(); commit(); }
  };
}
