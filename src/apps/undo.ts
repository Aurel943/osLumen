/** « Annuler » des opérations sur les fichiers, commun à toutes les fenêtres Fichiers et au bureau. */
import { defaire, dernier, noter, oublier } from '../core/historique';
import { errText } from '../system/controls';
import { fs, showPath, type Path } from '../fs';
import { toast } from '../shell/toast';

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

export const undoRename = (from: Path, name: string): void =>
  pushUndo(`renommage de « ${from.at(-1)} »`, () => fs().rename([...parent(from), name], from.at(-1)!));

/** Déplacements : chaque élément retourne d'où il vient. */
export const undoMove = (from: Path[], dir: Path): void =>
  pushUndo(`déplacement de ${what(from)}`, async () => { for (const p of from) await fs().move([...dir, p.at(-1)!], parent(p)); });

/** Éléments créés ou copiés : envoyés à la corbeille (jamais supprimés pour de bon). */
export const undoCreate = (made: Path[], label: string): void =>
  pushUndo(`${label} de ${what(made)}`, async () => { for (const p of made) await fs().remove(p); });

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
