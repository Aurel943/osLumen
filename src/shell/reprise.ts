/** Le bureau vient de repartir après un arrêt inattendu : on le dit, une fois la session déverrouillée. */
import { on } from '../core/bus';
import { toast } from './toast';

export function initReprise(): void {
  const dire = async () => {
    const { invoke } = await import('@tauri-apps/api/core');
    if (await invoke<boolean>('reprise').catch(() => false)) toast('Lumen OS s’est relancé', 'Le bureau s’est arrêté tout seul et vient de repartir. Vos autres applis sont restées ouvertes.');
  };
  on('session', () => void dire());
}
