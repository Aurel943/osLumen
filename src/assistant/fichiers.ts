/** Recherche de fichiers demandée à l'assistant : par mots, par genre et par période (nom du fichier, texte, date). */
import { dayKey } from '../apps/calendar/events';
import { fs, type Path } from '../fs';
import { plier } from '../fs/texte';
import { S } from '../settings/state';
import type { Demande, Genre } from './comprendre';

export type Cherche = Extract<Demande, { t: 'chercher' }>;
export interface Trouve { path: Path; mtime: number; score: number }

const EXT: Record<Genre, string[]> = {
  image: ['jpg', 'jpeg', 'png', 'gif', 'webp', 'bmp', 'svg'], video: ['mp4', 'm4v', 'webm', 'ogv', 'mov', 'mkv', 'avi'], son: ['mp3', 'ogg', 'oga', 'opus', 'wav', 'flac', 'm4a', 'aac'], pdf: ['pdf'],
  texte: ['txt', 'md'], tableau: ['ods', 'xlsx', 'xls', 'csv'], presentation: ['odp', 'pptx', 'ppt'], archive: ['zip', '7z', 'rar', 'gz', 'tar']
};
const ext = (n: string): string => plier(n.split('.').pop() ?? '');
/** Sans le pluriel : « factures » trouve « facture ». */
const racine = (m: string): string => { const p = plier(m); return p.length > 4 ? p.replace(/[sx]$/, '') : p; };
const bout = (nom: string, m: string): boolean => new RegExp(`(^|[^a-z0-9])${m.replace(/[^\w-]/g, '.')}($|[^a-z0-9])`).test(nom);

/** Note d'un fichier, ou 0 s'il ne répond pas à la demande. */
export function noter(p: Path, mtime: number, d: Cherche, parTexte: boolean, strict = true): number {
  const nom = plier(p.at(-1)!), chemin = plier(p.join('/'));
  if (d.genre && !EXT[d.genre].includes(ext(nom))) return 0;
  const r = d.mots.map(racine), n = r.filter(m => nom.includes(m)).length, c = r.filter(m => chemin.includes(m)).length;
  if (r.length && !parTexte && c < (strict ? r.length : 1)) return 0;
  let s = 1 + n * 3 + (c - n) + (parTexte ? 1 : 0);
  if (d.periode && strict) {
    const k = mtime ? dayKey(new Date(mtime)) : '';
    if (d.periode.mots.some(m => bout(nom, m))) s += 4; else if (k >= d.periode.du && k <= d.periode.au) s += 2; else return 0;
  }
  return s;
}

/** Fichiers trouvés, les meilleurs d'abord ; `large` : rien ne répondait à tout, la période ou un mot a été laissé de côté. */
export async function trouver(d: Cherche, max = 12): Promise<{ l: Trouve[]; large: boolean }> {
  const f = fs(), cand = new Map<string, { p: Path; texte: boolean }>();
  const ajoute = (l: Path[], texte = false) => l.forEach(p => { const k = p.join('/'); if (!cand.has(k)) cand.set(k, { p, texte }); else if (texte) cand.get(k)!.texte = true; });
  const parNom = (q: string, n: number) => f.search(q, n).catch(() => [] as Path[]);
  if (d.mots.length) {
    const [noms, textes] = await Promise.all([Promise.all(d.mots.map(m => parNom(racine(m), 200))), S.contenu ? f.searchText(d.mots.map(racine).join(' '), 40).catch(() => []) : []]);
    noms.forEach(l => ajoute(l)); ajoute(textes.map(t => t.path), true);
  } else if (d.genre) (await Promise.all(EXT[d.genre].map(e => parNom('.' + e, 400)))).forEach(l => ajoute(l));
  else ajoute(await parNom('.', 1500));
  // Une lecture par dossier donne la date de tout ce qu'il contient.
  const dossiers = [...new Set([...cand.values()].map(c => JSON.stringify(c.p.slice(0, -1))))].slice(0, 150);
  const dates = new Map(await Promise.all(dossiers.map(async k => [k, await f.details(JSON.parse(k) as Path).catch(() => ({} as Record<string, { mtime: number }>))] as const)));
  const passe = (strict: boolean): Trouve[] => [...cand.values()].map(({ p, texte }) => {
    const mtime = dates.get(JSON.stringify(p.slice(0, -1)))?.[p.at(-1)!]?.mtime ?? 0;
    return { path: p, mtime, score: noter(p, mtime, d, texte, strict) };
  }).filter(x => x.score > 0).sort((a, b) => b.score - a.score || b.mtime - a.mtime).slice(0, max);
  const l = passe(true);
  return l.length || (!d.periode && d.mots.length < 2) || !d.mots.length ? { l, large: false } : { l: passe(false), large: true };
}
