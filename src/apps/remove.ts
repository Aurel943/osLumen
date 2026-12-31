import { fs, FsError, removalKind, type Path } from '../fs';
import { onSystem } from '../fs/disks';
import { ask } from '../wm/dialog';
import { toast } from '../shell/toast';
import { undo, undoLabel, undoRemove } from './undo';

/** Suppression avec confirmation : corbeille quand c'est possible, sinon définitive (le message le dit). */
export function confirmRemove(host: HTMLElement, p: Path | Path[], done?: () => void): void {
  const l = (Array.isArray(p[0]) ? p : [p]) as Path[];
  if (!l.length) return;
  if (l.some(onSystem)) { toast('Suppression impossible', 'Les dossiers système sont en lecture seule.', 'error'); return; }
  const n = l.length === 1 ? `« ${l[0].at(-1)} »` : `ces ${l.length} éléments`, toTrash = removalKind(l[0]) === 'trash';
  ask(host, toTrash ? `Envoyer ${n} à la corbeille ?` : `Supprimer définitivement ${n} ?`, null, async () => {
    const gone: Path[] = [], ko: string[] = [], plein: Path[] = [];
    for (const x of l) {
      try { if ((await fs().remove(x)) === 'trash') gone.push(x); }
      catch (e) {
        // Disque plein au point que la corbeille ne peut plus rien noter : sans cette question, on ne pourrait plus libérer de place.
        if (toTrash && fs().removeForGood && e instanceof FsError && e.code === 'full') plein.push(x);
        ko.push(`${x.at(-1)} : ${(e as Error).message}`);
      }
    }
    if (plein.length) pourDeBon(host, plein, done);
    if (ko.length > plein.length) toast('Suppression impossible', ko.slice(0, 3).join(' · ') + (ko.length > 3 ? '…' : ''), 'error');
    if (ko.length < l.length) {
      const back = gone.length > 0 && await undoRemove(gone), label = undoLabel();
      const t = l.length === 1 ? l[0].at(-1)! : `${l.length - ko.length} éléments`;
      toast(toTrash ? 'Envoyé à la corbeille' : 'Supprimé', back ? `${t} · cliquez pour annuler` : t, 'notif', back ? () => { if (undoLabel() === label) void undo(); } : undefined);
    }
    done && done();
  });
}

function pourDeBon(host: HTMLElement, l: Path[], done?: () => void): void {
  const n = l.length === 1 ? `« ${l[0].at(-1)} »` : `ces ${l.length} éléments`;
  ask(host, `Le disque est trop plein pour utiliser la corbeille. Supprimer définitivement ${n} ?`, null, async () => {
    const ko: string[] = [];
    for (const x of l) try { await fs().removeForGood!(x); } catch (e) { ko.push(`${x.at(-1)} : ${(e as Error).message}`); }
    if (ko.length) toast('Suppression impossible', ko.slice(0, 3).join(' · ') + (ko.length > 3 ? '…' : ''), 'error');
    else toast('Supprimé définitivement', l.length === 1 ? l[0].at(-1)! : `${l.length} éléments`);
    done && done();
  }, undefined, 'Supprimer définitivement');
}

/** Message d'erreur lisible pour une opération sur les fichiers. */
export const fsFail = (what: string, e: unknown): void => toast(what, (e as Error).message);
