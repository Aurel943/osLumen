import './calendar.css';
import { $, esc } from '../../core/dom';
import { on } from '../../core/bus';
import { ask } from '../../wm/dialog';
import type { Win } from '../../wm/types';
import { REMINDERS, dayKey, eventsOn, monthGrid, newId, parseDay, remindAt, type CalEvent } from './events';
import { loadEvents, saveEvents } from './store';

const cap = (s: string): string => s.charAt(0).toUpperCase() + s.slice(1);
const isDay = (a: unknown): a is string => typeof a === 'string' && /^\d{4}-\d\d-\d\d$/.test(a);
const NAV = ['ArrowLeft', 'ArrowRight', 'ArrowUp', 'ArrowDown', 'Home', 'End', 'PageUp', 'PageDown'];

/** Calendrier : grille du mois, événements du jour choisi, rappels. */
export function initCal(w: Win, arg?: unknown): void {
  let sel = isDay(arg) ? arg : dayKey(new Date());
  let month = parseDay(sel); month.setDate(1);
  w.body.innerHTML = `<div class="cl"><section class="cl-m"><div class="cl-h"><b aria-live="polite"></b><button data-a="prev" aria-label="Mois précédent">‹</button><button data-a="today">Aujourd’hui</button><button data-a="next" aria-label="Mois suivant">›</button></div><div class="cl-g" role="grid" aria-label="Jours du mois"></div></section>
  <aside class="cl-s"><h3></h3><ul></ul><form><input name="t" placeholder="Nouvel événement" aria-label="Titre de l’événement" maxlength="80" required><div class="two"><input name="h" type="time" aria-label="Heure (facultatif)"><select name="r" aria-label="Rappel">${REMINDERS.map(([v, l], i) => `<option value="${v ?? ''}" ${i === 3 ? 'selected' : ''}>${l}</option>`).join('')}</select></div><button class="pri">Ajouter</button></form></aside></div>`;
  const grid = $('.cl-g', w.body), side = $('.cl-s', w.body), form = $<HTMLFormElement>('form', w.body);

  const r = () => {
    const evs = loadEvents(), today = dayKey(new Date());
    $('.cl-h b', w.body).textContent = cap(month.toLocaleDateString('fr-FR', { month: 'long', year: 'numeric' }));
    grid.innerHTML = ['Lun', 'Mar', 'Mer', 'Jeu', 'Ven', 'Sam', 'Dim'].map(d => `<span class="wd">${d}</span>`).join('') +
      monthGrid(month.getFullYear(), month.getMonth()).map(c => {
        const es = eventsOn(evs, c.key);
        const label = c.date.toLocaleDateString('fr-FR', { weekday: 'long', day: 'numeric', month: 'long' }) + (es.length ? `, ${es.length} événement${es.length > 1 ? 's' : ''}` : '');
        return `<button data-d="${c.key}" class="${c.out ? 'out' : ''} ${c.key === today ? 'today' : ''} ${c.key === sel ? 'sel' : ''}" tabindex="${c.key === sel ? 0 : -1}" aria-label="${label}" aria-selected="${c.key === sel}"><span>${c.date.getDate()}</span>${es.slice(0, 2).map(e => `<span class="ev">${esc(e.title)}</span>`).join('')}${es.length > 2 ? `<span class="ev">+${es.length - 2}</span>` : ''}</button>`;
      }).join('');
    const list = eventsOn(evs, sel);
    $('h3', side).textContent = cap(parseDay(sel).toLocaleDateString('fr-FR', { weekday: 'long', day: 'numeric', month: 'long' }));
    $('ul', side).innerHTML = list.length
      ? list.map(e => `<li><span>${esc(e.title)}<small>${e.time || 'Toute la journée'}${e.remind != null ? ' · ' + (REMINDERS.find(([v]) => v === e.remind)?.[1].toLowerCase() ?? '') : ''}</small></span><button data-del="${e.id}" aria-label="Supprimer « ${esc(e.title)} »">✕</button></li>`).join('')
      : '<p class="none">Aucun événement.</p>';
  };
  const pick = (k: string, focusIt = false) => {
    sel = k;
    const d = parseDay(k);
    if (d.getMonth() !== month.getMonth() || d.getFullYear() !== month.getFullYear()) month = new Date(d.getFullYear(), d.getMonth(), 1);
    r();
    if (focusIt) $<HTMLElement>(`[data-d="${k}"]`, grid)?.focus();
  };
  w.onclose = on('events', r);
  w.reopen = a => { if (isDay(a)) pick(a); };
  $('.cl-h', w.body).onclick = e => {
    const a = (e.target as Element).closest<HTMLElement>('[data-a]')?.dataset.a;
    if (a === 'prev') month = new Date(month.getFullYear(), month.getMonth() - 1, 1);
    if (a === 'next') month = new Date(month.getFullYear(), month.getMonth() + 1, 1);
    if (a === 'today') return pick(dayKey(new Date()));
    if (a) r();
  };
  grid.onclick = e => { const b = (e.target as Element).closest<HTMLElement>('[data-d]'); if (b) pick(b.dataset.d!); };
  grid.ondblclick = e => { if ((e.target as Element).closest('[data-d]')) $<HTMLInputElement>('input[name=t]', form).focus(); };
  grid.onkeydown = e => {
    if (!NAV.includes(e.key)) return;
    e.preventDefault();
    const d = parseDay(sel), wd = (d.getDay() + 6) % 7;
    const step: Record<string, () => void> = {
      ArrowLeft: () => d.setDate(d.getDate() - 1), ArrowRight: () => d.setDate(d.getDate() + 1),
      ArrowUp: () => d.setDate(d.getDate() - 7), ArrowDown: () => d.setDate(d.getDate() + 7),
      Home: () => d.setDate(d.getDate() - wd), End: () => d.setDate(d.getDate() + 6 - wd),
      PageUp: () => d.setMonth(d.getMonth() - 1), PageDown: () => d.setMonth(d.getMonth() + 1)
    };
    step[e.key](); pick(dayKey(d), true);
  };
  side.onclick = e => {
    const id = (e.target as Element).closest<HTMLElement>('[data-del]')?.dataset.del;
    const ev = id && loadEvents().find(x => x.id === id);
    if (ev) ask(w.el, `Supprimer l’événement « ${ev.title} » ?`, null, () => saveEvents(loadEvents().filter(x => x.id !== id)));
  };
  form.onsubmit = e => {
    e.preventDefault();
    const f = new FormData(form), title = String(f.get('t') || '').trim();
    if (!title) return;
    const rv = String(f.get('r'));
    const ev: CalEvent = { id: newId(), date: sel, time: String(f.get('h') || ''), title, remind: rv === '' ? null : +rv };
    // Un rappel déjà passé depuis plus d'une minute n'est pas envoyé.
    const t = remindAt(ev);
    if (t && t.getTime() < Date.now() - 60_000) ev.done = true;
    saveEvents([...loadEvents(), ev]);
    form.reset(); $<HTMLSelectElement>('select', form).selectedIndex = 3;
  };
  r();
}
