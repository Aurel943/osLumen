import { $, esc } from '../core/dom';
import { on } from '../core/bus';
import { agir, effacer, markRead, notifs, oublierNotifs, taire, toast, unread } from './toast';
import { menu, type MenuItem } from './contextmenu';
import { openApp } from '../wm/wm';
import { closePanels } from './panelBase';
import { dayKey, eventsOn, occursOn } from '../apps/calendar/events';
import { loadEvents } from '../apps/calendar/store';

let calM = new Date();

/** « 21:04 », « hier 21:04 » ou « 28 déc. 21:04 ». */
export function quand(d: Date, ici = new Date()): string {
  const h = d.toLocaleTimeString('fr-FR', { hour: '2-digit', minute: '2-digit' }), k = dayKey(d);
  if (k === dayKey(ici)) return h;
  const veille = new Date(ici.getFullYear(), ici.getMonth(), ici.getDate() - 1);
  return `${k === dayKey(veille) ? 'hier' : d.toLocaleDateString('fr-FR', { day: 'numeric', month: 'short' })} ${h}`;
}

/** Calendrier du mois affiché et liste des notifications. */
export function renderCal(): void {
  const y = calM.getFullYear(), m = calM.getMonth(), t = new Date();
  $('#cm').textContent = calM.toLocaleDateString('fr-FR', { month: 'long', year: 'numeric' }).replace(/^./, c => c.toUpperCase());
  const first = (new Date(y, m, 1).getDay() + 6) % 7;
  const evs = loadEvents(), today = dayKey(t);
  let c = ['L', 'M', 'M', 'J', 'V', 'S', 'D'].map(d => `<span class="h">${d}</span>`).join('');
  for (let i = 0; i < 42; i++) {
    const d = new Date(y, m, i - first + 1), k = dayKey(d), cl = [d.getMonth() !== m ? 'o' : '', k === today ? 't' : '', evs.some(e => occursOn(e, k)) ? 'ev' : ''].filter(Boolean).join(' ');
    c += `<span data-d="${k}" class="${cl}" role="button" tabindex="-1" title="Ouvrir dans le Calendrier">${d.getDate()}</span>`;
  }
  $('#cg').innerHTML = c;
  const ag = eventsOn(evs, today);
  $('#cagenda').innerHTML = ag.length ? '<small>Aujourd’hui</small>' + ag.map(e => `<div><b>${e.time || 'Journée'}</b><span>${esc(e.title)}</span></div>`).join('') : '';
  $('#nlist').innerHTML = notifs.length
    ? notifs.map((n, i) => `<div class="nt1${n.act ? ' act' : ''}" data-n="${i}"${n.act ? ' role="button" tabindex="0"' : ''}><button data-nx="${i}" aria-label="Effacer cette notification">✕</button><small>${quand(n.time)}</small><b>${esc(n.t)}</b><br>${esc(n.b)}</div>`).join('')
    : '<p class="mempty" style="padding:0">Aucune notification.</p>';
}

/** Ouverture du panneau : revient au mois courant. */
export function openCal(): void { calM = new Date(); renderCal(); }

export function initCalendar(): void {
  $('#cp').onclick = () => { calM = new Date(calM.getFullYear(), calM.getMonth() - 1, 1); renderCal(); };
  $('#cn').onclick = () => { calM = new Date(calM.getFullYear(), calM.getMonth() + 1, 1); renderCal(); };
  $('#cg').onclick = e => { const d = (e.target as Element).closest<HTMLElement>('[data-d]')?.dataset.d; if (d) openApp('calendar', d); };
  on('events', () => { if (!$('#cal').hidden) renderCal(); });
  $('#nclr').onclick = () => { oublierNotifs(); renderCal(); };
  const nl = $('#nlist');
  nl.onclick = e => {
    const t = e.target as Element, x = t.closest<HTMLElement>('[data-nx]'), n = t.closest<HTMLElement>('[data-n]');
    if (x) { effacer(notifs[+x.dataset.nx!]); renderCal(); }
    else if (n) { const a = notifs[+n.dataset.n!]?.act; if (a) { closePanels(); agir(a); } }
  };
  nl.oncontextmenu = e => {
    const n = (e.target as Element).closest<HTMLElement>('[data-n]'); if (!n) return;
    e.preventDefault();
    const nt = notifs[+n.dataset.n!], app = nt?.app;
    menu(e.clientX, e.clientY, [['Effacer', () => { effacer(nt); renderCal(); }], ...(app ? ['-', [`Ne plus afficher celles de « ${app} »`, () => {
      taire(app, true); toast(`« ${app} » n’affichera plus de notifications`, 'Cliquez pour revoir ce choix.', null, ['settings', 'systeme#Notifications']);
    }]] as MenuItem[] : []), '-', ['Réglages des notifications', () => openApp('settings', 'systeme#Notifications')]]);
  };
  nl.onkeydown = e => { if (e.key === 'Enter' && (e.target as Element).matches('.act')) (e.target as HTMLElement).click(); };
  const pastille = () => {
    if (!$('#cal').hidden) { renderCal(); if (unread()) markRead(); }
    // Pastille sur l'horloge : des notifications sont arrivées depuis la dernière visite.
    const n = $('#cal').hidden ? unread() : 0, c = $('#clk');
    c.classList.toggle('neuf', n > 0);
    c.setAttribute('aria-label', n ? `Date et notifications, ${n} nouvelle${n > 1 ? 's' : ''}` : 'Date et notifications');
  };
  on('notif', pastille); pastille();
}
