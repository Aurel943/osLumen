import './term.css';
import { inTauri } from '../../core/env';
import type { Win } from '../../wm/wm';
import { initSimTerm } from './sim';

/** Terminal : le vrai shell dans l'appli de bureau, les commandes de Lumen dans un navigateur. */
export function initTerm(w: Win): void {
  if (!inTauri()) return initSimTerm(w);
  import('./pty').then(m => m.initPty(w)).catch(() => initSimTerm(w));
}
