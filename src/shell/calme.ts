/** Horaires de « Ne pas déranger » : activé et coupé tout seul ; un changement à la main tient jusqu'à l'heure suivante. */
import { S } from '../settings/state';
import { inRange } from '../system/regles';
import { poserDnd } from './espaces';
import { renderQuick } from './quick';

/** Ce que les horaires ont demandé la dernière fois ; null : jamais regardé, ou horaires coupés. */
let dernier: boolean | null = null;
export function checkDnd(d = new Date()): void {
  const t = `${String(d.getHours()).padStart(2, '0')}:${String(d.getMinutes()).padStart(2, '0')}`;
  const ici = S.dndAuto && inRange(t, S.dndFrom, S.dndTo), avant = dernier ?? false;
  dernier = S.dndAuto ? ici : null;
  if (ici === avant) return;
  poserDnd(ici); renderQuick();
}
