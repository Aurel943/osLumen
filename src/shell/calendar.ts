import { $, esc } from '../core/dom';
import { on } from '../core/bus';
import { notifs } from './toast';
import { openApp } from '../wm/wm';
import { dayKey, eventsOn } from '../apps/calendar/events';
import { loadEvents } from '../apps/calendar/store';

let calM = new Date();

/** Calendrier du mois affiché et liste des notifications. */
export function renderCal(): void {
  const y = calM.getFullYear(), m = calM.getMonth(), t = new Date();
  $('#cm').textContent = calM.toLocaleDateString('fr-FR', { month: 'long', year: 'numeric' }).replace(/^./, c => c.toUpperCase());
  const first = (new Date(y, m, 1).getDay() + 6) % 7;
  const evs = loadEvents(), has = new Set(evs.map(e => e.date)), today = dayKey(t);
  let c = ['L', 'M', 'M', 'J', 'V', 'S', 'D'].map(d => `<span class="h">${d}</span>`).join('');
  for (let i = 0; i < 42; i++) {
    const d = new Date(y, m, i - first + 1), k = dayKey(d), cl = [d.getMonth() !== m ? 'o' : '', k === today ? 't' : '', has.has(k) ? 'ev' : ''].filter(Boolean).join(' ');
    c += `<span data-d="${k}" class="${cl}" role="button" tabindex="-1" title="Ouvrir dans le Calendrier">${d.getDate()}</span>`;
  }
  $('#cg').innerHTML = c;
  const ag = eventsOn(evs, today);
  $('#cagenda').innerHTML = ag.length ? '<small>Aujourd’hui</small>' + ag.map(e => `<div><b>${e.time || 'Journée'}</b><span>${esc(e.title)}</span></div>`).join('') : '';
  $('#nlist').innerHTML = notifs.length
    ? notifs.slice(0, 6).map(n => `<div class="nt1"><small>${n.time.toLocaleTimeString('fr-FR', { hour: '2-digit', minute: '2-digit' })}</small><b>${esc(n.t)}</b><br>${esc(n.b)}</div>`).join('')
    : '<p class="mempty" style="padding:0">Aucune notification.</p>';
}

/** Ouverture du panneau : revient au mois courant. */
export function openCal(): void { calM = new Date(); renderCal(); }

export function initCalendar(): void {
  $('#cp').onclick = () => { calM = new Date(calM.getFullYear(), calM.getMonth() - 1, 1); renderCal(); };
  $('#cn').onclick = () => { calM = new Date(calM.getFullYear(), calM.getMonth() + 1, 1); renderCal(); };
  $('#cg').onclick = e => { const d = (e.target as Element).closest<HTMLElement>('[data-d]')?.dataset.d; if (d) openApp('calendar', d); };
  on('events', () => { if (!$('#cal').hidden) renderCal(); });
  $('#nclr').onclick = () => { notifs.length = 0; renderCal(); };
  on('notif', () => { if (!$('#cal').hidden) renderCal(); });
}
