/** Archives .zip : extraire et compresser, toujours en passant par l'interface FileSystem. */
import { unzipSync, zipSync, type Zippable } from 'fflate';
import { fs, type Path } from '.';
import { uniqName } from './tree';
import { FsError } from './types';
import { memeNom, nomRefuse } from './texte';

/** Limites de sécurité : une archive piégée ne doit pas remplir le disque. */
const MAX_FILES = 5000, MAX_BYTES = 1024 ** 3;

/** Chemin sûr à l'intérieur de l'archive : pas de « .. », pas de chemin absolu, pas de fichier caché. */
export function safeParts(name: string): string[] | null {
  const parts = name.replace(/\\/g, '/').split('/').filter(Boolean);
  if (!parts.length || parts.some(s => s === '..' || s === '.' || s.startsWith('.') || /[:*?"<>|]/.test(s))) return null;
  return parts;
}

const names = async (dir: Path) => (await fs().list(dir)).map(e => e.name);

/** Nom d'archive rendu acceptable ici (« 12:30.txt » devient « 12_30.txt ») : le fichier est extrait plutôt qu'oublié. */
const propre = (s: string): string => { const n = s.replace(/[:*?"<>|\u0000-\u001f\u007f]/gu, '_').replace(/[ .]+$/, m => '_'.repeat(m.length)); return nomRefuse(n) ? '_' + n : n; };

/** Retire pour de bon un dossier commencé : incomplet, il ferait croire à une extraction réussie. */
async function defaire(dest: Path): Promise<void> {
  if (await fs().remove(dest) === 'deleted') return;
  const l = (await fs().bin.list()).filter(i => memeNom(i.name, dest.at(-1)!) && i.origin.join('/') === dest.slice(0, -1).join('/')).sort((a, b) => b.deletedAt - a.deletedAt);
  if (l[0]) await fs().bin.purge([l[0].id]);
}

/** Extrait l'archive dans un nouveau dossier à côté d'elle ; renvoie ce dossier. `laisses` : éléments cachés non extraits. */
export async function extractZip(p: Path, laisses?: (n: number) => void): Promise<Path> {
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
  let ignores = 0;
  const pris = new Set<string>();
  try {
    for (const [name, bytes] of Object.entries(files)) {
      const brut = name.replace(/\\/g, '/').split('/').filter(Boolean), parts = brut.some(s => s.startsWith('.')) ? null : safeParts(brut.map(propre).join('/'));
      if (!parts) { if (!name.endsWith('/')) ignores++; continue; }
      if (name.endsWith('/')) { await ensure(parts); continue; }
      // Deux noms différents dans l'archive peuvent devenir le même ici : aucun n'écrase l'autre.
      const bout = parts.at(-1)!, i = bout.lastIndexOf('.');
      for (let k = 2; pris.has(parts.join('/').toLowerCase()); k++) parts[parts.length - 1] = i > 0 ? `${bout.slice(0, i)} (${k})${bout.slice(i)}` : `${bout} (${k})`;
      pris.add(parts.join('/').toLowerCase());
      await ensure(parts.slice(0, -1));
      await fs().writeBytes([...dest, ...parts], bytes);
    }
  } catch (e) { await defaire(dest).catch(() => { /* disque débranché : rien à retirer */ }); throw e; }
  if (ignores) laisses?.(ignores);
  return dest;
}

/** Ajoute fichiers et dossiers à une archive en mémoire, dans les limites de sécurité. */
function packer() {
  let count = 0, total = 0, fichiers = 0;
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
      total += b.length; fichiers++;
      if (total > MAX_BYTES) throw new FsError('full', 'trop volumineux pour une archive (plus de 1 Go)');
      // Déjà compressés : stockés tels quels, c'est bien plus rapide.
      into[name] = /\.(zip|png|jpe?g|gif|webp|mp[34]|m4a|ogg|webm|mkv|pdf|gz|7z|rar)$/i.test(name) ? [b, { level: 0 }] : b;
    }
  };
  return { add, fichiers: () => fichiers };
}

/** Compresse un fichier ou un dossier en « nom.zip » dans le même dossier ; renvoie le nom de l'archive. `laisses` : éléments cachés non compressés. */
export async function compressZip(p: Path, laisses?: (n: number) => void): Promise<string> {
  const root: Zippable = {}, paquet = packer();
  await paquet.add(p, root, p.at(-1)!);
  const parent = p.slice(0, -1);
  const zipName = uniqName(await names(parent), p.at(-1)!.replace(/\.[^.]+$/, '') || 'Archive', '.zip');
  await fs().writeBytes([...parent, zipName], zipSync(root));
  const m = await fs().measure(p).catch(() => null);
  if (m && !m.partiel && m.fichiers > paquet.fichiers()) laisses?.(m.fichiers - paquet.fichiers());
  return zipName;
}

/**
 * Archive plusieurs dossiers (chacun sous le nom donné) et des fichiers en mémoire dans dir/base.zip ;
 * crée dir au besoin et renvoie le nom de l'archive.
 */
export async function zipTo(dir: Path, base: string, items: [Path, string][], extra: Record<string, Uint8Array> = {}): Promise<string> {
  const root: Zippable = { ...extra }, { add } = packer();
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
