/** Site : l'état d'avant de chaque fichier enregistré est gardé dans IndexedDB (en mémoire si elle manque). */
import { fs, type Path } from '../fs';
import { surRemplacement } from '../fs/browser';
import { openIdb, type FsStore } from '../fs/idb';
import type { DirNode } from '../fs/tree';
import type { Disparu, Etat, Liste, Version } from './versions';

type Index = Record<string, Version[]>;
/** États gardés par fichier, taille maximale, et temps pendant lequel des enregistrements rapprochés n'en font qu'un. */
const PAR = 20, MAX = 5e6, PAS = 30_000;
let base: FsStore | null = null, index: Index = {}, pret: Promise<void> | null = null, dernierAjout: Record<string, number> = {};
const memoire = new Map<string, Uint8Array>();
const ouvrir = (): Promise<void> => (pret ??= (async () => {
  if (typeof indexedDB === 'undefined') return;
  try { base = await openIdb('lumen-versions'); index = (await base.load() as unknown as Index | null) ?? {}; } catch { base = null; }
})());
const garder = async () => { await base?.save(index as unknown as DirNode).catch(() => { /* stockage plein */ }); };
const cle = (c: string, id: number) => `${id}|${c}`;
const octets = (d: string | Uint8Array): Uint8Array => (typeof d === 'string' ? new TextEncoder().encode(d) : d);
async function effacer(c: string, l: Version[]): Promise<void> { l.forEach(v => memoire.delete(cle(c, v.id))); await base?.del(l.map(v => cle(c, v.id))).catch(() => {}); }

async function ajouter(p: Path, contenu: string | Uint8Array, quand: number): Promise<void> {
  const b = octets(contenu), c = p.join('/'), t = Date.now();
  if (p[0] === 'Corbeille' || !b.length || b.length > MAX) return;
  await ouvrir();
  const l = index[c] ??= [];
  // Une série d'enregistrements : l'état d'avant la série suffit.
  if (l.length && t - (dernierAjout[c] ?? 0) < PAS) { dernierAjout[c] = t; return; }
  dernierAjout[c] = t;
  const id = Math.max(quand || t, (l.at(-1)?.id ?? 0) + 1);
  if (base) await base.put(cle(c, id), b).catch(() => { memoire.set(cle(c, id), b); }); else memoire.set(cle(c, id), b);
  l.push({ id, taille: b.length });
  if (l.length > PAR) await effacer(c, l.splice(0, l.length - PAR));
  await garder();
}
export async function regler(actif: boolean): Promise<void> { surRemplacement(actif ? ajouter : null); await ouvrir(); }

export async function lister(p: Path): Promise<Liste> {
  await ouvrir();
  const e = await fs().stat(p), l = [...index[p.join('/')] ?? []];
  if (!e || e.dir) return { versions: l, present: false };
  const d = (await fs().details(p.slice(0, -1)))[p.at(-1)!];
  return { versions: [...l, { id: Math.max(d.mtime, (l.at(-1)?.id ?? 0) + 1), taille: d.size }], present: true };
}
export async function lire(p: Path, id: number): Promise<Uint8Array> {
  await ouvrir();
  const c = p.join('/');
  if (!index[c]?.some(v => v.id === id)) return fs().readBytes(p);
  const b = memoire.get(cle(c, id)) ?? await base?.get(cle(c, id));
  if (!b) throw new Error('cette version n’existe plus');
  return octets(b);
}
export async function revenir(p: Path, id: number): Promise<number | null> {
  const b = await lire(p, id), c = p.join('/'), existait = !!(await fs().stat(p));
  // L'état remplacé est toujours gardé, même juste après un autre enregistrement.
  dernierAjout[c] = 0;
  let q: Path = [];
  for (const s of p.slice(0, -1)) { q = [...q, s]; if (!(await fs().stat(q))) await fs().mkdir(q); }
  await fs().writeBytes(p, b); dernierAjout[c] = 0;
  return existait ? index[c]?.at(-1)?.id ?? null : null;
}
export async function disparus(d: Path): Promise<Disparu[]> {
  await ouvrir();
  const pre = d.length ? `${d.join('/')}/` : '', out: Disparu[] = [];
  for (const [chemin, l] of Object.entries(index)) if (l.length && chemin.startsWith(pre) && !(await fs().stat(chemin.split('/')))) out.push({ chemin, version: l.at(-1)! });
  return out.sort((a, b) => b.version.id - a.version.id);
}
export async function oublier(p?: Path): Promise<void> {
  await ouvrir();
  for (const c of p ? [p.join('/')] : Object.keys(index)) { await effacer(c, index[c] ?? []); delete index[c]; delete dernierAjout[c]; }
  await garder();
}
export async function etat(): Promise<Etat> {
  await ouvrir();
  const l = Object.values(index).flat();
  return { actif: true, fichiers: Object.keys(index).length, versions: l.length, place: l.reduce((s, v) => s + v.taille, 0), partage: false };
}
