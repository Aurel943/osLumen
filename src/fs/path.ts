import type { Path } from './tree';

/**
 * Résout un chemin saisi (terminal) par rapport au dossier courant.
 * « / » part de la racine, « .. » remonte (sans dépasser la racine), « . » et les « / » répétés sont ignorés.
 * Sans argument, renvoie une copie du dossier courant.
 */
export function resolvePath(cwd: Path, a?: string): Path {
  if (!a) return [...cwd];
  const p = a.startsWith('/') ? [] : [...cwd];
  for (const s of a.split('/').filter(Boolean)) {
    if (s === '..') p.pop();
    else if (s !== '.') p.push(s);
  }
  return p;
}
