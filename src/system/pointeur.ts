/** Pavé tactile et souris (session Lumen OS) : réglages posés sur les appareils par Rust (pointeur.rs). */
import { inTauri } from '../core/env';
import { S } from '../settings/state';

export interface Presents { pave: boolean; souris: boolean }
/** Applique les réglages ; dit quels appareils sont là, ou null hors de la session. */
export async function poserPointeur(): Promise<Presents | null> {
  if (!inTauri()) return null;
  const { invoke } = await import('@tauri-apps/api/core');
  const { tap, padNatural, padSpeed, padTyping, mouseNatural, mouseSpeed, leftHanded } = S;
  return invoke<Presents | null>('pointeur_set', { r: { tap, padNatural, padSpeed, padTyping, mouseNatural, mouseSpeed, leftHanded } }).catch(() => null);
}
