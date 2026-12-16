import { store } from '../core/store';
import { emit } from '../core/bus';
import { DEF, getNode, type DirNode, type FNode, type Path } from './tree';

/** Système de fichiers du mode navigateur : un arbre JSON gardé dans le localStorage (« lumen.fs »). */
let root: DirNode = (() => { const f = store.get<DirNode | null>('fs', null); return f && f.t === 'dir' ? f : DEF(); })();

export const fsRoot = (): DirNode => root;
export const node = (p: Path): FNode | null => getNode(root, p);

/** Enregistre l'arbre et prévient le bureau et les fenêtres. Renvoie false si le stockage est plein. */
export function fsChanged(): boolean {
  const ok = store.set('fs', root);
  emit('fs:changed');
  return ok;
}

/** Revient au contenu de départ (sans enregistrer). */
export function resetFS(): void { root = DEF(); }
