/** Sonnerie d'une alarme ou d'un minuteur : visible par-dessus tout (écran verrouillé compris) jusqu'à ce qu'on l'arrête. */
import './ring.css';
import { $, h } from '../core/dom';
import { play } from './sound';

/** Durée de la sonnerie ; l'alerte reste affichée ensuite. */
const RING = 120_000, EVERY = 2_500, SNOOZE = 10 * 60_000;

export function ring(title: string, text: string): void {
  let box = document.getElementById('ring');
  if (!box) { box = h('div', ''); box.id = 'ring'; document.body.append(box); }
  const c = h('div', 'ringc', '<b></b><p></p><div><button data-later>Dans 10 min</button><button class="pri" data-stop>Arrêter</button></div>');
  c.setAttribute('role', 'alertdialog'); c.setAttribute('aria-label', title);
  $('b', c).textContent = title; $('p', c).textContent = text;
  play('alarm');
  const t0 = Date.now(), iv = setInterval(() => { if (Date.now() - t0 < RING) play('alarm'); else clearInterval(iv); }, EVERY);
  const stop = () => { clearInterval(iv); c.remove(); };
  $('[data-stop]', c).onclick = stop;
  $('[data-later]', c).onclick = () => { stop(); setTimeout(() => ring(title, text), SNOOZE); };
  box.append(c);
}
