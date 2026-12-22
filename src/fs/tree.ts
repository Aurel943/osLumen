/** Arborescence de fichiers en mémoire (sérialisable en JSON) et fonctions pures pour la parcourir. */
import type { Path } from './types';
export type { Path } from './types';

interface Meta {
  /** Date de modification (ms). */
  m?: number;
}
/** Fichier : contenu dans `c`, ou rangé à part (IndexedDB) sous l'identifiant `r`, avec sa taille `s` en octets. */
interface Leaf extends Meta { c: string; r?: string; s?: number }
export interface DirNode extends Meta { t: 'dir'; c: Record<string, FNode> }
export interface TxtNode extends Leaf { t: 'txt' }
export interface ImgNode extends Leaf { t: 'img' }
/** Autre fichier (archive, PDF, son…) : contenu en base64. */
export interface BinNode extends Leaf { t: 'bin' }
export type FileNode = TxtNode | ImgNode | BinNode;
export type FNode = DirNode | FileNode;

export const txt = (c: string): TxtNode => ({ t: 'txt', c });
export const dir = (c?: Record<string, FNode>): DirNode => ({ t: 'dir', c: c || {} });

/** Contenu de départ du mode navigateur (fichiers d'exemple). */
export const DEF = (): DirNode => dir({
  Bureau: dir({ 'Mémo.txt': txt("Penser à :\n- essayer le mode nuit (Paramètres rapides, en bas à droite)\n- dessiner quelque chose dans Dessin\n- battre l'ordinateur au morpion\n\n(fichier d'exemple)") }),
  Documents: dir({
    'Bienvenue.txt': txt("Bienvenue sur Lumen OS !\n\nAstuces :\n- Double-cliquez une icône du bureau pour ouvrir une appli.\n- Glissez une fenêtre contre le bord gauche ou droit pour l'ancrer sur une moitié de l'écran.\n- Glissez-la tout en haut pour l'agrandir, double-cliquez la barre de titre pour basculer.\n- Clic droit sur le bureau ou la barre des tâches pour les menus contextuels.\n- Ctrl + Alt + T ouvre le terminal.\n- Tout ce que vous créez reste enregistré dans ce navigateur.\n\n(fichier d'exemple)"),
    'Liste de courses.txt': txt("Pain\nBeurre demi-sel\nFraises\nFarine T45\nŒufs (x12)\nCafé"),
    Projets: dir({ 'Idées.txt': txt("1. Un jeu de cartes en ligne\n2. Un carnet de recettes\n3. Une appli pour suivre ses dépenses") })
  }),
  Images: dir(),
  Musique: dir(),
  'Téléchargements': dir({ 'Lisez-moi.txt': txt("Ce dossier est vide pour l'instant.\nLes dessins enregistrés vont dans Images.") })
});

/** Nœud au chemin p depuis root, ou null. */
export function getNode(root: DirNode, p: Path): FNode | null {
  let n: FNode | undefined = root;
  for (const s of p) { if (!n || n.t !== 'dir' || !Object.hasOwn(n.c, s)) return null; n = n.c[s]; }
  return n || null;
}

/** Premier nom libre parmi names : « base.ext », puis « base (2).ext », « base (3).ext »… */
export function uniqName(names: Iterable<string>, base: string, ext: string): string {
  const taken = new Set(names);
  let n = base + ext, i = 2;
  while (taken.has(n)) n = `${base} (${i++})${ext}`;
  return n;
}
/** Nom d'une copie dans un dossier : le nom d'origine s'il est libre, sinon « nom - Copie.ext », « nom - Copie (2).ext »… */
export function copyName(names: Iterable<string>, name: string): string {
  const taken = new Set(names);
  if (!taken.has(name)) return name;
  const m = /^(.+?)(\.[^.]+)?$/.exec(name)!;
  return uniqName(taken, `${m[1]} - Copie`, m[2] ?? '');
}
export const uniq = (d: DirNode, base: string, ext: string): string => uniqName(Object.keys(d.c), base, ext);

/** Nettoie un nom saisi : pas de séparateur de chemin, espaces rognés, 80 caractères au plus. */
export const clean = (v: unknown): string => String(v).replace(/[/\\]/g, '-').trim().slice(0, 80);

/** Tous les chemins sous n (parcours en profondeur), ajoutés à acc. */
export function walk(n: DirNode, p: Path, acc: Path[]): Path[] {
  for (const [k, v] of Object.entries(n.c)) { acc.push([...p, k]); if (v.t === 'dir') walk(v, [...p, k], acc); }
  return acc;
}
