import { emit } from '../core/bus';
import { readInfo, type SysInfo } from './info';

/** Dernière mesure, rafraîchie toutes les 2 s (le Moniteur et la zone de notification l'écoutent). */
let last: SysInfo | null = null;
export const lastInfo = (): SysInfo | null => last;

async function tick(): Promise<void> {
  try { last = await readInfo(); emit('sys', last); } catch { /* mesure indisponible : on garde la précédente */ }
}

export function initSysLive(): void {
  tick();
  setInterval(() => { if (!document.hidden) tick(); }, 2000);
  addEventListener('online', tick);
  addEventListener('offline', tick);
}
