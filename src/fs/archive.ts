/** Archives .zip : extraire et compresser, toujours en passant par l'interface FileSystem. */
import { unzipSync, zipSync, type Zippable } from 'fflate';
import { fs, type Path } from '.';
import { uniqName } from './tree';
import { FsError } from './types';

/** Limites de sécurité : une archive piégée ne doit pas remplir le disque. */
const MAX_FILES = 5000, MAX_BYTES = 1024 ** 3;

/** Chemin sûr à l'intérieur de l'archive : pas de « .. », pas de chemin absolu, pas de fichier caché. */
export function safeParts(name: string): string[] | null {
  const parts = name.replace(/\\/g, '/').split('/').filter(Boolean);
  if (!parts.length || parts.some(s => s === '..' || s === '.' || s.startsWith('.') || /[:*?"<>|]/.test(s))) return null;
  return parts;
}

const names = async (dir: Path) => (await fs().list(dir)).map(e => e.name);

/** Extrait l'archive dans un nouveau dossier à côté d'elle ; renvoie ce dossier. */
export async function extractZip(p: Path): Promise<Path> {
  const data = await fs().readBytes(p);
  let count = 0, total = 0;
  const files = unzipSync(data, {
    filter: f => {
      if (++count > MAX_FILES) throw new FsError('full', 'trop de fichiers dans l’archive');
      total += f.originalSize;
      if (total > MAX_BYTES) throw new FsError('full', 'archive trop volumineuse une fois extraite');
      return true;
    }
  });
  const parent = p.slice(0, -1), base = p.at(-1)!.replace(/\.zip$/i, '') || 'Archive';
  const dest = [...parent, uniqName(await names(parent), base, '')];
  await fs().mkdir(dest);
  const made = new Set<string>();
  const ensure = async (dir: Path) => {
    for (let i = 1; i <= dir.length; i++) {
      const k = dir.slice(0, i).join('/');
      if (made.has(k)) continue;
      made.add(k);
      if (!(await fs().stat([...dest, ...dir.slice(0, i)]))) await fs().mkdir([...dest, ...dir.slice(0, i)]);
    }
  };
  for (const [name, bytes] of Object.entries(files)) {
    const parts = safeParts(name); if (!parts) continue;
    if (name.endsWith('/')) { await ensure(parts); continue; }
    await ensure(parts.slice(0, -1));
    await fs().writeBytes([...dest, ...parts], bytes);
  }
  return dest;
}

/** Ajoute fichiers et dossiers à une archive en mémoire, dans les limites de sécurité. */
function packer() {
  let count = 0, total = 0;
  const add = async (src: Path, into: Zippable, name: string): Promise<void> => {
    if (++count > MAX_FILES) throw new FsError('full', 'trop de fichiers à compresser');
    const st = await fs().stat(src);
    if (!st) return;
    if (st.dir) {
      const sub: Zippable = {};
      into[name] = sub;
      for (const e of await fs().list(src)) await add([...src, e.name], sub, e.name);
    } else {
      const b = await fs().readBytes(src);
      total += b.length;
      if (total > MAX_BYTES) throw new FsError('full', 'trop volumineux pour une archive (plus de 1 Go)');
      // Déjà compressés : stockés tels quels, c'est bien plus rapide.
      into[name] = /\.(zip|png|jpe?g|gif|webp|mp[34]|m4a|ogg|webm|mkv|pdf|gz|7z|rar)$/i.test(name) ? [b, { level: 0 }] : b;
    }
  };
  return add;
}

/** Compresse un fichier ou un dossier en « nom.zip » dans le même dossier ; renvoie le nom de l'archive. */
export async function compressZip(p: Path): Promise<string> {
  const root: Zippable = {};
  await packer()(p, root, p.at(-1)!);
  const parent = p.slice(0, -1);
  const zipName = uniqName(await names(parent), p.at(-1)!.replace(/\.[^.]+$/, '') || 'Archive', '.zip');
  await fs().writeBytes([...parent, zipName], zipSync(root));
  return zipName;
}

/**
 * Archive plusieurs dossiers (chacun sous le nom donné) et des fichiers en mémoire dans dir/base.zip ;
 * crée dir au besoin et renvoie le nom de l'archive.
 */
export async function zipTo(dir: Path, base: string, items: [Path, string][], extra: Record<string, Uint8Array> = {}): Promise<string> {
  const root: Zippable = { ...extra }, add = packer();
  for (const [src, name] of items) await add(src, root, name);
  if (!(await fs().stat(dir))) await fs().mkdir(dir);
  const zipName = uniqName(await names(dir), base, '.zip');
  await fs().writeBytes([...dir, zipName], zipSync(root));
  return zipName;
}

/** Lit un seul fichier d'une archive (null s'il n'y est pas). */
export async function readFromZip(p: Path, name: string): Promise<Uint8Array | null> {
  return unzipSync(await fs().readBytes(p), { filter: f => f.name === name })[name] ?? null;
}
