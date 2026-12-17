/** Luminosité : celle de l'écran quand l'ordinateur la pilote (portable sous Lumen OS), sinon un voile sur l'interface. */
import { inTauri } from '../core/env';
import { S, saveS } from '../settings/state';

let hw = false, timer = 0;
/** Vrai quand le curseur règle le rétroéclairage de l'écran. */
export const hwBrightness = (): boolean => hw;

async function invoke<T>(cmd: string, args?: Record<string, unknown>): Promise<T> {
  const { invoke } = await import('@tauri-apps/api/core');
  return invoke<T>(cmd, args);
}

/** Lit la luminosité réelle au démarrage ; renvoie vrai si l'écran est pilotable. */
export async function initBrightness(): Promise<boolean> {
  if (!inTauri()) return false;
  const v = await invoke<number | null>('brightness_get').catch(() => null);
  if (v === null) return false;
  hw = true; S.bright = Math.max(30, v); saveS();
  return true;
}

/** Nouvelle valeur du curseur (30 à 100). */
export function setBrightness(v: number): void {
  S.bright = v; saveS();
  if (!hw) return;
  clearTimeout(timer);
  timer = window.setTimeout(() => invoke('brightness_set', { level: v }).catch(() => { hw = false; }), 60);
}
