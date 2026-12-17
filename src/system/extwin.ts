/**
 * Session Lumen OS sur Linux : fenêtres des autres applis (Firefox, .exe, Boutique) dans la barre des tâches,
 * et leurs notifications affichées comme celles de Lumen. Rien dans un navigateur ni sur Windows et macOS.
 */
import { emit } from '../core/bus';
import { inTauri } from '../core/env';
import { toast } from '../shell/toast';
import { isSession } from './controls';
import { lock } from '../shell/session';

export interface ExtWin { id: number; title: string; class: string; active: boolean; hidden: boolean; icon: string | null }

/** Fenêtres des autres applis, dans l'ordre d'ouverture. */
export let EXT: ExtWin[] = [];
/** Dernière fenêtre externe active : le clic sur la barre des tâches donne d'abord le clavier à Lumen OS. */
let last = 0;
export const lastExt = (): number => last;

async function invoke<T>(cmd: string, args?: Record<string, unknown>): Promise<T> {
  const { invoke } = await import('@tauri-apps/api/core');
  return invoke<T>(cmd, args);
}

export function extAction(w: ExtWin, action: 'activate' | 'minimize' | 'close'): void {
  if (action === 'activate') last = w.id;
  invoke('ext_window_action', { id: w.id, action }).catch(() => { /* fenêtre déjà fermée */ }).finally(poll);
}

let sig = '';
async function poll(): Promise<void> {
  const v = await invoke<ExtWin[]>('ext_windows').catch(() => [] as ExtWin[]);
  const a = v.find(w => w.active); if (a) last = a.id;
  const s = JSON.stringify(v.map(w => [w.id, w.title, w.hidden, w.active, !!w.icon]));
  if (s !== sig) { sig = s; EXT = v; emit('ext:change'); }
}

export async function initExtWindows(): Promise<void> {
  if (!inTauri() || !(await isSession())) return;
  poll(); setInterval(poll, 1000);
  const { listen } = await import('@tauri-apps/api/event');
  await listen<{ app: string; summary: string; body: string }>('lumen:notif', e => {
    const n = e.payload;
    toast(n.summary || n.app, n.summary ? n.body : n.body || '');
  });
  // Mise en veille (capot fermé…) : écran verrouillé au réveil.
  await listen('lumen:sleep', () => lock());
}
