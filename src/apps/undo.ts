/** « Annuler » des opérations sur les fichiers, commun à toutes les fenêtres Fichiers et au bureau. */
import { fs, showPath, type Path } from '../fs';
import { toast } from '../shell/toast';

interface Op { label: string; run: () => Promise<void> }
const MAX = 30;
let ops: Op[] = [];

export const undoLabel = (): string | null => ops.at(-1)?.label ?? null;
export const pushUndo = (label: string, run: () => Promise<void>): void => { ops.push({ label, run }); ops = ops.slice(-MAX); };
export const clearUndo = (): void => { ops = []; };

/** Annule la dernière opération. */
export async function undo(): Promise<void> {
  const o = ops.pop();
  if (!o) return;
  try { await o.run(); toast('Annulé', o.label, null); }
  catch (e) { toast('Annulation impossible', (e as Error).message, 'error'); }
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
