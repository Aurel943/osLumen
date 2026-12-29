/** État des mises à jour, partagé par Paramètres et par le rappel affiché à l'ouverture de session. */
import { emit } from '../core/bus';
import { inTauri } from '../core/env';
import { checkUpdates, errText, installUpdates, lumenOutdated, type Updates } from './controls';
import { annonce, toast, type Clic } from '../shell/toast';

export const U: { info: Updates | null; checking: boolean; installing: boolean; at: number } = { info: null, checking: false, installing: false, at: 0 };

/** Nombre de mises à jour installables d'ici (Lumen OS compris). */
export const pending = (u: Updates | null): number => (u ? (lumenOutdated(u) ? 1 : 0) + (u.system?.length ?? 0) : 0);

export async function refreshUpdates(): Promise<void> {
  if (!inTauri() || U.checking || U.installing) return;
  U.checking = true; emit('updates');
  U.info = await checkUpdates();
  U.checking = false; U.at = Date.now(); emit('updates');
}

export async function installAll(): Promise<void> {
  const u = U.info;
  if (!u || U.installing) return;
  const lumen = lumenOutdated(u) && u.selfUpdate;
  U.installing = true; emit('updates');
  toast('Installation des mises à jour', u.appUpdate
    ? 'Téléchargement de la nouvelle version de Lumen OS. Il redémarrera tout seul dans un instant.'
    : 'Saisissez votre mot de passe si demandé, puis laissez l’ordinateur allumé.', null);
  try {
    await installUpdates(lumen);
    toast('Mises à jour installées', lumen ? 'La nouvelle version de Lumen OS s’ouvrira à la prochaine ouverture de session.' : 'L’ordinateur est à jour.');
  } catch (e) {
    toast('Mises à jour non installées', errText(e), 'error');
  } finally {
    U.installing = false; emit('updates');
  }
  await refreshUpdates();
}

/** Vérifie quelques minutes après l'ouverture de session, puis toutes les 6 heures ; prévient si besoin. */
export function watchUpdates(open: Clic): void {
  if (!inTauri()) return;
  const tick = async () => {
    await refreshUpdates();
    const n = pending(U.info);
    if (n) annonce('Mises à jour', 'Mises à jour disponibles', `${n} mise${n > 1 ? 's' : ''} à jour à installer. Cliquez pour les voir.`, open);
  };
  setTimeout(tick, 3 * 60_000);
  setInterval(tick, 6 * 3600_000);
}
