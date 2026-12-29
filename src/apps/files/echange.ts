/** Couper, copier, coller, glisser et déposer : communs à toutes les fenêtres Fichiers et au bureau. */
import { fs, freeName, sameOrInside, type Path } from '../../fs';
import { emit, on } from '../../core/bus';
import { toast } from '../../shell/toast';
import { undoCreate, undoMove } from '../undo';
import { publier, vider } from '../../system/presse';
import { memeNom, nomRefuse } from '../../fs/texte';

export const same = (a: Path, b: Path): boolean => a.length === b.length && a.every((s, i) => s === b[i]);
export const many = (n: number): string => `${n} élément${n > 1 ? 's' : ''}`;

/** Presse-papiers des fichiers, commun avec les autres applis dans la session Lumen OS. */
let clip: { items: Path[]; cut: boolean; /** Éléments copiés ailleurs que Lumen ne peut pas ouvrir. */ ailleurs?: number } | null = null;
on('presse', p => {
  // Un texte ou une image copiés remplacent les fichiers, comme partout ailleurs.
  const neuf = p.genre === 'fichiers' && p.chemins.length + p.ailleurs ? { items: p.chemins.map(c => c.split('/')), cut: p.couper, ailleurs: p.ailleurs } : null;
  if (!clip && !neuf) return;
  clip = neuf; emit('clip');
});
export const getClip = (): typeof clip => clip;
/** « Coller « a.txt » », ou null s'il n'y a rien à coller. */
export const pasteLabel = (): string | null => clip && !clip.items.length ? 'Coller' : clip && `Coller ${clip.items.length === 1 ? `« ${clip.items[0].at(-1)} »` : many(clip.items.length)}`;
/** Élément en attente de déplacement (affiché plus clair). */
export const isCut = (p: Path): boolean => !!clip?.cut && clip.items.some(x => same(x, p));

export function take(l: Path[], cut: boolean): void {
  if (!l.length) return;
  clip = { items: l, cut };
  toast(cut ? 'Coupé' : 'Copié', (l.length === 1 ? l[0].at(-1) : many(l.length)) + ' · Ctrl + V pour coller', null);
  emit('clip');
  void publier(l, cut);
}

/** Déplace (ou copie) les éléments dans le dossier dir ; renvoie les chemins obtenus. */
export async function put(src: Path[], dir: Path, cut: boolean): Promise<Path[]> {
  if (src.some(p => sameOrInside(dir, p))) { toast('Impossible', 'Un dossier ne peut pas aller dans lui-même.', 'error'); return []; }
  const todo = cut ? src.filter(p => !same(p.slice(0, -1), dir)) : src, ok: Path[] = [], made: Path[] = [], ko: string[] = [];
  if (!todo.length) return [];
  const slow = setTimeout(() => toast(cut ? 'Déplacement en cours…' : 'Copie en cours…', many(todo.length), null), 1200);
  for (const p of todo) {
    try {
      if (cut) { await fs().move(p, dir); ok.push(p); made.push([...dir, p.at(-1)!]); }
      else made.push([...dir, await fs().copy(p, dir)]);
    } catch (e) { ko.push(`${p.at(-1)} : ${(e as Error).message}`); }
  }
  clearTimeout(slow);
  if (ko.length) toast(cut ? 'Déplacement impossible' : 'Copie impossible', ko.slice(0, 3).join(' · ') + (ko.length > 3 ? '…' : ''), 'error');
  if (made.length) { if (cut) undoMove(ok, dir); else undoCreate(made, 'copie'); }
  return made;
}

export async function paste(dir: Path): Promise<Path[]> {
  if (!clip) return [];
  const c = clip;
  if (c.ailleurs) toast(c.items.length ? 'Collage incomplet' : 'Collage impossible', `${many(c.ailleurs)} hors de votre dossier personnel et des disques branchés, ou cachés : Lumen n’y a pas accès.`, 'error');
  if (!c.items.length) return [];
  if (c.cut) { clip = null; emit('clip'); if (!c.ailleurs) void vider(); }
  return put(c.items, dir, c.cut);
}

/** Éléments en train d'être glissés depuis une fenêtre Fichiers. */
let dragged: Path[] | null = null;
export const getDragged = (): Path[] | null => dragged;
export const setDragged = (l: Path[] | null): void => { dragged = l; };

/** Le glissé vient de l'ordinateur (site : fichiers de l'appareil). */
export const fromOutside = (e: DragEvent): boolean => !dragged && !!e.dataTransfer?.types.includes('Files');

/** Enregistre dans dir des fichiers déposés depuis l'ordinateur. */
export async function importFiles(files: File[], dir: Path): Promise<Path[]> {
  const made: Path[] = [], ko: string[] = [];
  const slow = setTimeout(() => toast('Copie en cours…', many(files.length), null), 800);
  for (const f of files) {
    const n = f.name.normalize('NFC');
    try {
      if (nomRefuse(n)) throw new Error('nom non autorisé');
      const names = (await fs().list(dir)).map(e => e.name), i = n.lastIndexOf('.'), base = i > 0 ? n.slice(0, i) : n, ext = i > 0 ? n.slice(i) : '';
      const libre = names.some(x => memeNom(x, n)) ? await freeName(dir, base, ext) : n;
      await fs().writeBytes([...dir, libre], new Uint8Array(await f.arrayBuffer()));
      made.push([...dir, libre]);
    } catch (e) { ko.push(`${n} : ${(e as Error).message}`); }
  }
  clearTimeout(slow);
  if (ko.length) toast('Copie impossible', ko.slice(0, 3).join(' · ') + (ko.length > 3 ? '…' : ''), 'error');
  if (made.length) { undoCreate(made, 'copie'); toast(made.length === 1 ? 'Fichier ajouté' : `${made.length} fichiers ajoutés`, made.length === 1 ? made[0].at(-1) : undefined, null); }
  return made;
}

/** Icônes du bureau glissées au-dessus d'une fenêtre : Fichiers y répond en appelant accepter(). */
export interface Depot { paths: Path[]; copie: boolean; lacher: boolean; pris: boolean }
export const DEPOT = 'lumen:depot';
/** Prévient l'élément sous la souris ; renvoie vrai si un dossier accepte le dépôt. */
export function proposerDepot(sous: Element, paths: Path[], copie: boolean, lacher: boolean): boolean {
  const d: Depot = { paths, copie, lacher, pris: false };
  sous.dispatchEvent(new CustomEvent(DEPOT, { bubbles: true, detail: d }));
  return d.pris;
}
