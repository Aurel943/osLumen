/** Paramètres › Mises à jour : revenir au système d'avant une mise à jour. */
import { esc } from '../../core/dom';
import { inTauri } from '../../core/env';
import { errText, power } from '../../system/controls';
import { RB, copyLabel, loadRollback, rollbackDo } from '../../system/retour';
import { toast } from '../../shell/toast';
import { ask } from '../../wm/dialog';
import type { Win } from '../../wm/wm';
import { card, group } from './cartes';

export function rollbackSection(): string {
  const r = RB.info, off = RB.busy ? 'disabled' : '', mots = 'restaurer restauration copie instantané snapshot annuler mise à jour';
  if (!r) return group('Revenir en arrière', card('Indisponible sur cet ordinateur', 'Il faut un Lumen OS installé depuis une image ISO récente (disque en Btrfs). Vos fichiers restent protégés par la Sauvegarde.', '', mots));
  if (r.booted) return group('Revenir en arrière', card(`Copie du ${esc(copyLabel(r.booted))}`, 'L’ordinateur a démarré sur cette copie. Gardez-la si tout va bien, ou redémarrez pour retrouver le système habituel.',
    `<span class="btns"><button class="pri" data-rbk="garder" ${off}>Garder cette copie</button></span>`, mots));
  return group('Revenir en arrière',
    card('Copies du système', RB.busy ? 'Opération en cours… Laissez l’ordinateur allumé.' : 'Prises toutes seules avant chaque mise à jour. Vos documents, photos et réglages ne reculent jamais. Si l’ordinateur ne démarre plus : Échap au démarrage, puis « Revenir en arrière ».',
      `<span class="btns"><button data-rbk="creer" ${off}>Copier maintenant</button></span>`, mots),
    ...r.copies.map(c => card(esc(copyLabel(c.id)), [esc(c.reason), c.version ? `Lumen OS ${esc(c.version)}` : ''].filter(Boolean).join(' · '),
      `<span class="btns"><button data-rbk="supprimer" data-id="${esc(c.id)}" ${off} aria-label="Supprimer la copie du ${esc(copyLabel(c.id))}">Supprimer</button><button data-rbk="restaurer" data-id="${esc(c.id)}" ${off} aria-label="Revenir à la copie du ${esc(copyLabel(c.id))}">Revenir à cet état</button></span>`, mots)));
}

export function rollbackClick(w: Win, t: HTMLElement): boolean {
  const a = t.dataset.rbk as 'creer' | 'garder' | 'restaurer' | 'supprimer' | undefined, id = t.dataset.id ?? null;
  if (!a) return false;
  const run = (ok: () => void) => rollbackDo(a, id).then(ok, e => toast('Opération impossible', errText(e), 'error'));
  const restart = () => ask(w.el, 'Le système choisi s’ouvrira au prochain démarrage. Redémarrer maintenant ? Enregistrez d’abord vos documents ouverts.', null, () => {
    if (inTauri()) power('reboot').catch(e => toast('Redémarrage impossible', errText(e), 'error')); else toast('Démo du site', 'Rien n’a été redémarré.');
  });
  if (a === 'creer') void run(() => toast('Copie du système créée'));
  else if (a === 'garder') void run(() => toast('Copie gardée', 'Elle est maintenant le système habituel. L’ancien reste dans la liste des copies.'));
  else if (a === 'supprimer') ask(w.el, `Supprimer la copie du ${copyLabel(id!)} ? Elle ne va pas dans la corbeille.`, null, () => void run(() => toast('Copie supprimée')));
  else ask(w.el, `Revenir au système du ${copyLabel(id!)} ? Les applis et mises à jour installées depuis disparaîtront ; vos fichiers personnels ne changent pas. L’état actuel reste dans la liste des copies.`, null, () => void run(restart));
  return true;
}
export const rollbackLoad = (): void => void loadRollback();
