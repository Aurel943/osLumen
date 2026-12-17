import { emit } from '../core/bus';
import { readInfo, type SysInfo } from './info';
import { Q } from '../settings/state';

/** Dernière mesure, rafraîchie toutes les 2 s (le Moniteur et la zone de notification l'écoutent). */
let last: SysInfo | null = null;
export const lastInfo = (): SysInfo | null => last;

async function tick(): Promise<void> {
  try { last = await readInfo(); emit('sys', last); } catch { /* mesure indisponible : on garde la précédente */ }
}

export function initSysLive(): void {
  tick();
  // Économiseur : une mesure toutes les 10 s au lieu de 2 s.
  let n = 0;
  setInterval(() => { n++; if (!document.hidden && (!Q.eco || n % 5 === 0)) tick(); }, 2000);
  addEventListener('online', tick);
  addEventListener('offline', tick);
}
