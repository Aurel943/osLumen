/** « Annuler » des opérations sur les fichiers, commun à toutes les fenêtres Fichiers et au bureau. */
import { defaire, dernier, noter, oublier } from '../core/historique';
import { errText } from '../system/controls';
import { fs, showPath, type Path } from '../fs';
import { toast } from '../shell/toast';
import { suivreFavoris } from './files/favoris';
import { transferer } from './files/transfert';

export const undoLabel = (): string | null => { const t = dernier('fichier')?.texte; return t ? t[0].toLowerCase() + t.slice(1) : null; };
export const pushUndo = (label: string, run: () => Promise<void>): void => noter('fichier', label[0].toUpperCase() + label.slice(1), run);
export const clearUndo = (): void => oublier('fichier');

/** Annule la dernière opération sur les fichiers, ou le geste `id` de l'historique. */
export async function undo(id = dernier('fichier')?.id): Promise<void> {
  if (id === undefined) return;
  try { const t = await defaire(id); if (t) toast('Annulé', t, null); }
  catch (e) { toast('Annulation impossible', errText(e), 'error'); }
}

const parent = (p: Path): Path => p.slice(0, -1);
const what = (l: Path[]): string => (l.length === 1 ? `« ${l[0].at(-1)} »` : `${l.length} éléments`);

export function undoRename(from: Path, name: string): void {
  const to = [...parent(from), name];
  suivreFavoris(from, to);
  pushUndo(`renommage de « ${from.at(-1)} »`, async () => { await fs().rename(to, from.at(-1)!); suivreFavoris(to, from); });
}

/** Élément arrivé à destination. `ancien` : celui qu'il a remplacé, dans la corbeille ('' : perdu ou introuvable). */
export interface Fait { de: Path; vers: Path; ancien?: string }
/** Copies et déplacements : une copie va à la corbeille, un élément déplacé retourne d'où il vient, et ce qui a été remplacé revient. */
export function undoPut(faits: Fait[], cut: boolean): void {
  if (cut) for (const f of faits) suivreFavoris(f.de, f.vers);
  // Ce qui est défait sort de la liste : après une erreur, un deuxième essai reprend où on en était.
  let reste = [...faits];
  const remettre = async (f: Fait) => {
    reste = reste.filter(x => x !== f);
    if (cut) suivreFavoris(f.vers, f.de);
    if (f.ancien) await fs().bin.restore([f.ancien]);
    else if (f.ancien === '') toast('Ancien élément non remis', `« ${f.vers.at(-1)} » avait été remplacé et n’a pas pu être repris dans la corbeille.`);
  };
  pushUndo(`${cut ? 'déplacement' : 'copie'} de ${what(faits.map(f => f.de))}`, async () => {
    const l = [...reste];
    if (!cut) { for (const f of l) { await fs().remove(f.vers); await remettre(f); } return; }
    const { ko, annule } = await transferer(l.map(f => ({ p: f.vers, dir: parent(f.de), nom: f.de.at(-1)! })), true, i => remettre(l[i]));
    if (ko.length || annule) throw new Error(ko[0] ?? 'arrêtée en cours de route');
  });
}

/** Éléments créés ou copiés : envoyés à la corbeille (jamais supprimés pour de bon). */
export function undoCreate(made: Path[], label: string): void {
  const reste = [...made]; // après une erreur, un deuxième essai reprend où on en était
  pushUndo(`${label} de ${what(made)}`, async () => { while (reste.length) { await fs().remove(reste[0]); reste.shift(); } });
}

/** Suppressions : repris dans la corbeille, si elle est consultable ici. */
export async function undoRemove(gone: Path[]): Promise<boolean> {
  if (!(await fs().bin.canList())) return false;
  pushUndo(`suppression de ${what(gone)}`, async () => {
    const items = (await fs().bin.list()).sort((a, b) => b.deletedAt - a.deletedAt), ids: string[] = [];
    for (const p of gone) {
      const i = items.find(x => x.name === p.at(-1) && x.origin.join('/') === parent(p).join('/') && !ids.includes(x.id));
      if (!i) throw new Error(`« ${showPath(p)} » n’est plus dans la corbeille`);
      ids.push(i.id);
    }
    await fs().bin.restore(ids);
  });
  return true;
}
