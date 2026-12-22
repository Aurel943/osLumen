/** Mode nuit : horaires automatiques, et teinte de l'écran entier dans la session Lumen OS (sinon un voile sur Lumen). */
import { inTauri } from '../core/env';
import { store } from '../core/store';
import { S, saveS } from '../settings/state';
import { inRange } from './regles';

let hw = false, sent: boolean | null = null;
/** Vrai quand la carte graphique teinte tout l'écran : le voile de l'interface serait en trop. */
export const hwNight = (): boolean => hw;

/** Envoie l'état à l'écran ; `force` : après un changement d'écran, qui remet les couleurs d'origine. */
export async function syncNight(done: () => void, force = false): Promise<void> {
  if (!inTauri() || (S.night === sent && !force) || (sent === null && !S.night)) return;
  sent = S.night;
  const { invoke } = await import('@tauri-apps/api/core');
  const v = S.night && await invoke<boolean>('night_set', { on: true }).catch(() => false);
  if (!S.night) await invoke('night_set', { on: false }).catch(() => { /* rien à remettre */ });
  if (v !== hw) { hw = v; done(); }
}

/** Aux heures choisies, active ou coupe le mode nuit ; un changement à la main tient jusqu'à l'heure suivante. */
export function checkNight(done: () => void): void {
  if (!S.nightAuto) { store.remove('nuit'); return; }
  const d = new Date(), t = `${String(d.getHours()).padStart(2, '0')}:${String(d.getMinutes()).padStart(2, '0')}`;
  const now = inRange(t, S.nightFrom, S.nightTo);
  if (store.get<boolean | null>('nuit', null) === now) return;
  store.set('nuit', now);
  if (S.night !== now) { S.night = now; saveS(); done(); }
}
