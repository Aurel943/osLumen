import { createBrowserFS } from './browser';
import { uniqName } from './tree';
import type { FileSystem, Path } from './types';

export * from './types';

let current: FileSystem | null = null;

/** Système de fichiers actif. */
export function fs(): FileSystem {
  if (!current) throw new Error('Système de fichiers non initialisé');
  return current;
}
export function setFS(f: FileSystem): void { current = f; }

/** Dans l'appli Tauri, les vrais fichiers ; dans un navigateur, l'arbre du localStorage. */
export const inTauri = (): boolean => typeof window !== 'undefined' && '__TAURI_INTERNALS__' in window;

export async function initFS(): Promise<FileSystem> {
  const f = inTauri() ? await (await import('./tauri')).createTauriFS() : createBrowserFS();
  setFS(f);
  return f;
}

/** Premier nom libre dans le dossier d (« base.ext », « base (2).ext »…). */
export async function freeName(d: Path, base: string, ext: string): Promise<string> {
  const names = await fs().list(d).then(l => l.map(e => e.name), () => []);
  return uniqName(names, base, ext);
}

/** Libellé de la suppression : corbeille ou définitive. */
export function removalKind(p: Path): 'trash' | 'deleted' {
  const t = fs().trash;
  if (fs().kind === 'tauri') return 'trash';
  return t && t.every((s, i) => p[i] === s) ? 'deleted' : 'trash';
}
