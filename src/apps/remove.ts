import { fs, removalKind, type Path } from '../fs';
import { ask } from '../wm/dialog';
import { toast } from '../shell/toast';

/** Suppression avec confirmation : corbeille quand c'est possible, sinon définitive (le message le dit). */
export function confirmRemove(host: HTMLElement, p: Path, done?: () => void): void {
  const n = p.at(-1)!, toTrash = removalKind(p) === 'trash';
  ask(host, toTrash ? `Envoyer « ${n} » à la corbeille ?` : `Supprimer définitivement « ${n} » ?`, null, async () => {
    try {
      const r = await fs().remove(p);
      toast(r === 'trash' ? 'Envoyé à la corbeille' : 'Supprimé', n);
      done && done();
    } catch (e) { toast('Suppression impossible', `${n} : ${(e as Error).message}`); }
  });
}

/** Message d'erreur lisible pour une opération sur les fichiers. */
export const fsFail = (what: string, e: unknown): void => toast(what, (e as Error).message);
