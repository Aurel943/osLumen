/**
 * Retour en arrière : copies du système prises avant chaque mise à jour (disque Btrfs, session Lumen OS).
 * Les fichiers personnels n'en font pas partie. Sur le site, une démo en mémoire.
 */
import { emit } from '../core/bus';
import { inTauri } from '../core/env';
import { urgent, type Clic } from '../shell/toast';

export interface Copy { id: string; version: string; reason: string }
export interface Rollback { copies: Copy[]; booted: string | null }
export type RollbackAction = 'creer' | 'garder' | 'restaurer' | 'supprimer';

export const RB: { info: Rollback | null; busy: string } = { info: null, busy: '' };

const stamp = (d: Date): string => { const p = (n: number) => String(n).padStart(2, '0'); return `${d.getFullYear()}${p(d.getMonth() + 1)}${p(d.getDate())}-${p(d.getHours())}${p(d.getMinutes())}${p(d.getSeconds())}`; };
const demo: Rollback = { booted: null, copies: [2, 9].map((days, i) => ({ id: stamp(new Date(Date.now() - days * 86_400_000)), version: `1.1.${60 - i}`, reason: 'Avant une mise à jour' })) };

/** « 20261222-153005 » → date locale. */
export function copyDate(id: string): Date {
  const m = /^(\d{4})(\d\d)(\d\d)-(\d\d)(\d\d)(\d\d)$/.exec(id);
  return m ? new Date(+m[1], +m[2] - 1, +m[3], +m[4], +m[5], +m[6]) : new Date(NaN);
}
export const copyLabel = (id: string): string => copyDate(id).toLocaleString('fr-FR', { weekday: 'long', day: 'numeric', month: 'long', hour: '2-digit', minute: '2-digit' });

async function call<T>(cmd: string, args?: Record<string, unknown>): Promise<T> {
  const { invoke } = await import('@tauri-apps/api/core');
  return invoke<T>(cmd, args);
}

export async function loadRollback(): Promise<void> {
  RB.info = inTauri() ? await call<Rollback | null>('rollback_info').catch(() => null) : demo;
  emit('updates');
}

export async function rollbackDo(action: RollbackAction, id: string | null = null): Promise<void> {
  RB.busy = action; emit('updates');
  try {
    if (inTauri()) await call('rollback_do', { action, id });
    else if (action === 'supprimer') demo.copies = demo.copies.filter(c => c.id !== id);
    else if (action !== 'garder') demo.copies.unshift({ id: stamp(new Date()), version: demo.copies[0]?.version ?? '1.1.60', reason: action === 'creer' ? 'Copie demandée' : 'Avant le retour en arrière' });
  } finally { RB.busy = ''; await loadRollback(); }
}

/** À l'ouverture : prévient si l'ordinateur a démarré sur une copie (choisie dans le menu de démarrage). */
export async function watchRollback(open: Clic): Promise<void> {
  if (!inTauri()) return;
  await loadRollback();
  if (RB.info?.booted) urgent('Vous êtes sur une copie du système', `Celle du ${copyLabel(RB.info.booted)}. Cliquez pour la garder, ou redémarrez pour retrouver le système habituel.`, 'notif', open);
}
