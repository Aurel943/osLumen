import { $ } from '../core/dom';
import { timer } from '../apps/clock/timer';
import { toast } from './toast';

/** Met à jour l'heure de la barre et de l'écran de verrouillage, et sonne la fin du minuteur. */
export function clockTick(): void {
  const n = new Date();
  const t = n.toLocaleTimeString('fr-FR', { hour: '2-digit', minute: '2-digit' });
  $('#cT').textContent = t; $('#cD').textContent = n.toLocaleDateString('fr-FR'); $('#lkT').textContent = t;
  $('#lkD').textContent = n.toLocaleDateString('fr-FR', { weekday: 'long', day: 'numeric', month: 'long' }).replace(/^./, c => c.toUpperCase());
  if (timer.end && Date.now() >= timer.end) { timer.end = 0; toast('Minuteur terminé', 'Le temps est écoulé.', 'alarm'); }
}

export function initClock(): void { setInterval(clockTick, 1000); }
