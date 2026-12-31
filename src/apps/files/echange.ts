/** Couper, copier, coller, glisser et déposer : communs à toutes les fenêtres Fichiers et au bureau. */
import { fs, freeName, onSystem, sameOrInside, type Path } from '../../fs';
import { emit, on } from '../../core/bus';
import { toast } from '../../shell/toast';
import { undoCreate, undoPut, type Fait } from '../undo';
import { publier, vider } from '../../system/presse';
import { memeNom, nomRefuse } from '../../fs/texte';
import { uniqName } from '../../fs/tree';
import { same } from './chemins';
import { prevoir, type Prevu } from './conflits';
import { transferer } from './transfert';

export { same };
export const many = (n: number): string => `${n} élément${n > 1 ? 's' : ''}`;

/** Presse-papiers des fichiers, commun avec les autres applis dans la session Lumen OS. */
let clip: { items: Path[]; cut: boolean; /** Éléments copiés ailleurs que Lumen ne peut pas ouvrir. */ ailleurs?: number } | null = null;
/** Change à chaque copie, ici ou dans une autre appli. */
let copies = 0;
on('presse', p => {
  copies++;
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
  if (l.some(onSystem)) cut = false;
  clip = { items: l, cut }; copies++;
  toast(cut ? 'Coupé' : 'Copié', (l.length === 1 ? l[0].at(-1) : many(l.length)) + ' · Ctrl + V pour coller', null);
  emit('clip');
  void publier(l, cut);
}

/** Où retrouver, dans la corbeille, l'élément qu'on vient d'y envoyer ; '' si elle n'est pas consultable. */
async function dansCorbeille(p: Path): Promise<string> {
  if (!(await fs().bin.canList().catch(() => false))) return '';
  const l = (await fs().bin.list().catch(() => [])).filter(i => memeNom(i.name, p.at(-1)!) && same(i.origin, p.slice(0, -1)));
  return l.sort((a, b) => b.deletedAt - a.deletedAt)[0]?.id ?? '';
}

/** Dossier système : l'explique et renvoie true. */
function lectureSeule(dir: Path): boolean {
  if (!onSystem(dir)) return false;
  toast('Dossier système', 'Il est en lecture seule : rien ne peut y être ajouté depuis Fichiers.', 'error');
  return true;
}
/** Déplace (ou copie) les éléments dans le dossier dir ; renvoie les chemins obtenus. Un nom déjà pris est demandé avant de commencer. */
export async function put(src: Path[], dir: Path, cut: boolean): Promise<Path[]> {
  if (lectureSeule(dir)) return [];
  // Rien ne quitte un dossier système : un déplacement y devient une copie.
  if (src.some(onSystem)) cut = false;
  if (src.some(p => sameOrInside(dir, p))) { toast('Impossible', 'Un dossier ne peut pas aller dans lui-même.', 'error'); return []; }
  const todo = cut ? src.filter(p => !same(p.slice(0, -1), dir)) : src;
  if (!todo.length) return [];
  let l: Prevu[] | null;
  try { l = await prevoir(todo, dir, cut); }
  catch (e) { toast(cut ? 'Déplacement impossible' : 'Copie impossible', (e as Error).message, 'error'); return []; }
  if (!l?.length) return [];
  const faits: Fait[] = [], noms = new Set((await fs().list(dir).catch(() => [])).map(e => e.name));
  // Remplacement : le nouveau arrive d'abord sous un autre nom. L'ancien ne part à la corbeille qu'une fois tout copié.
  const taches = l.map(x => { const nom = x.ancien ? uniqName([...noms, ...l!.map(y => y.nom)], x.nom, ' (nouveau)') : x.nom; noms.add(nom); return { p: x.p, dir, nom }; });
  const { ko, annule, laisses } = await transferer(taches, cut, async (i, nom) => {
    const x = l![i], arrive = [...dir, nom];
    if (!x.ancien) { faits.push({ de: x.p, vers: arrive }); return; }
    let sorti: 'trash' | 'deleted';
    try { sorti = await fs().remove(x.ancien); }
    catch (e) {
      // L'ancien ne peut pas partir : le nouveau retourne d'où il vient, rien n'a changé.
      if (cut) await fs().move(arrive, x.p.slice(0, -1), { nom: x.p.at(-1)! }); else await fs().remove(arrive);
      throw new Error(`l’ancien n’a pas pu être remplacé (${(e as Error).message})`);
    }
    const ancien = sorti === 'trash' ? await dansCorbeille(x.ancien) : '';
    try { await fs().rename(arrive, x.nom); faits.push({ de: x.p, vers: [...dir, x.nom], ancien }); }
    catch (e) { faits.push({ de: x.p, vers: arrive, ancien }); throw e; }
  });
  if (ko.length) toast(cut ? 'Déplacement impossible' : 'Copie impossible', ko.slice(0, 3).join(' · ') + (ko.length > 3 ? '…' : ''), 'error');
  if (laisses) toast('Copie sans quelques éléments', `Ce disque n’accepte pas ${laisses > 1 ? `${laisses} raccourcis ou éléments cachés` : 'un raccourci ou un élément caché'}. L’original n’a pas changé.`, null);
  if (annule) toast(cut ? 'Déplacement annulé' : 'Copie annulée', faits.length ? `${many(faits.length)} déjà ${cut ? 'déplacé' : 'copié'}${faits.length > 1 ? 's' : ''}. Ctrl + Z pour revenir en arrière.` : 'Rien n’a changé.', null);
  if (faits.length) undoPut(faits, cut);
  return faits.map(f => f.vers);
}

export async function paste(dir: Path): Promise<Path[]> {
  if (!clip) return [];
  const c = clip;
  if (c.ailleurs) toast(c.items.length ? 'Collage incomplet' : 'Collage impossible', `${many(c.ailleurs)} hors de votre dossier personnel et des disques branchés, ou cachés : Lumen n’y a pas accès.`, 'error');
  if (!c.items.length) return [];
  if (c.cut) { clip = null; emit('clip'); }
  const avant = copies, made = await put(c.items, dir, c.cut);
  // Autre chose a été copié pendant un long déplacement : on n'y touche pas.
  if (!c.cut || copies !== avant) return made;
  // Rien n'a bougé (question annulée, erreur) : on peut recoller ailleurs.
  if (!made.length) { clip = c; emit('clip'); } else if (!c.ailleurs) void vider();
  return made;
}

/** Éléments en train d'être glissés depuis une fenêtre Fichiers. */
let dragged: Path[] | null = null;
export const getDragged = (): Path[] | null => dragged;
export const setDragged = (l: Path[] | null): void => { dragged = l; };

/** Le glissé vient de l'ordinateur (site : fichiers de l'appareil). */
export const fromOutside = (e: DragEvent): boolean => !dragged && !!e.dataTransfer?.types.includes('Files');

/** Enregistre dans dir des fichiers déposés depuis l'ordinateur. */
export async function importFiles(files: File[], dir: Path): Promise<Path[]> {
  if (lectureSeule(dir)) return [];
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
