import { $, esc } from '../core/dom';
import { on } from '../core/bus';
import { notifs } from './toast';

let calM = new Date();

/** Calendrier du mois affiché et liste des notifications. */
export function renderCal(): void {
  const y = calM.getFullYear(), m = calM.getMonth(), t = new Date();
  $('#cm').textContent = calM.toLocaleDateString('fr-FR', { month: 'long', year: 'numeric' }).replace(/^./, c => c.toUpperCase());
  const first = (new Date(y, m, 1).getDay() + 6) % 7, days = new Date(y, m + 1, 0).getDate(), prev = new Date(y, m, 0).getDate();
  let c = ['L', 'M', 'M', 'J', 'V', 'S', 'D'].map(d => `<span class="h">${d}</span>`).join('');
  for (let i = 0; i < 42; i++) {
    const d = i - first + 1;
    if (d < 1) c += `<span class="o">${prev + d}</span>`;
    else if (d > days) c += `<span class="o">${d - days}</span>`;
    else c += `<span class="${d === t.getDate() && m === t.getMonth() && y === t.getFullYear() ? 't' : ''}">${d}</span>`;
  }
  $('#cg').innerHTML = c;
  $('#nlist').innerHTML = notifs.length
    ? notifs.slice(0, 6).map(n => `<div class="nt1"><small>${n.time.toLocaleTimeString('fr-FR', { hour: '2-digit', minute: '2-digit' })}</small><b>${esc(n.t)}</b><br>${esc(n.b)}</div>`).join('')
    : '<p class="mempty" style="padding:0">Aucune notification.</p>';
}

/** Ouverture du panneau : revient au mois courant. */
export function openCal(): void { calM = new Date(); renderCal(); }

export function initCalendar(): void {
  $('#cp').onclick = () => { calM = new Date(calM.getFullYear(), calM.getMonth() - 1, 1); renderCal(); };
  $('#cn').onclick = () => { calM = new Date(calM.getFullYear(), calM.getMonth() + 1, 1); renderCal(); };
  $('#nclr').onclick = () => { notifs.length = 0; renderCal(); };
  on('notif', () => { if (!$('#cal').hidden) renderCal(); });
}
