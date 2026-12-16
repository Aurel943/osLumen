import { fs, type Entry, type Path } from '../../fs';
import { resolvePath } from '../../fs/path';

export interface Completion { value: string; options: string[] }

/** Plus long préfixe commun (sans casse) d'une liste de noms. */
export function commonPrefix(xs: string[]): string {
  if (!xs.length) return '';
  let p = xs[0];
  for (const x of xs) while (!x.toLowerCase().startsWith(p.toLowerCase())) p = p.slice(0, -1);
  return p;
}

/**
 * Complète la ligne `line` : le premier mot parmi les commandes, les suivants parmi les fichiers.
 * `list` lit un dossier (par défaut celui de Lumen) ; renvoie la ligne complétée et les choix possibles.
 */
export async function complete(line: string, cmds: string[], cwd: Path, list: (p: Path) => Promise<Entry[]> = p => fs().list(p)): Promise<Completion> {
  const sp = line.lastIndexOf(' ');
  const word = line.slice(sp + 1), head = line.slice(0, sp + 1);
  if (sp < 0) {
    const m = [...new Set(cmds)].filter(c => c.startsWith(word.toLowerCase())).sort();
    if (m.length === 1) return { value: m[0] + ' ', options: m };
    return { value: commonPrefix(m).length > word.length ? commonPrefix(m) : line, options: m };
  }
  const slash = word.lastIndexOf('/');
  const dirPart = word.slice(0, slash + 1), base = word.slice(slash + 1);
  const dir = dirPart ? resolvePath(cwd, dirPart === '/' ? '/' : dirPart.replace(/\/$/, '')) : cwd;
  const entries = await list(dir).catch(() => [] as Entry[]);
  const m = entries.filter(e => e.name.toLowerCase().startsWith(base.toLowerCase())).map(e => e.name + (e.dir ? '/' : ''));
  if (m.length === 1) return { value: head + dirPart + m[0] + (m[0].endsWith('/') ? '' : ' '), options: m };
  const cp = commonPrefix(m);
  return { value: cp.length > base.length ? head + dirPart + cp : line, options: m };
}
