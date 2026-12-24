import './calendar.css';
import { $, esc } from '../../core/dom';
import { on } from '../../core/bus';
import { ask } from '../../wm/dialog';
import { fs, freeName, type Path } from '../../fs';
import { openApp } from '../../wm/wm';
import { toast } from '../../shell/toast';
import type { Win } from '../../wm/types';
import { REMINDERS, addDays, dayKey, eventsOn, monthGrid, newId, parseDay, remindText, repeatText, skipPast, startsOn, type CalEvent } from './events';
import { mergeEvents, parseIcs, toIcs } from './ics';
import { changeEvents, loadEvents } from './store';

const cap = (s: string): string => s.charAt(0).toUpperCase() + s.slice(1);
const isDay = (a: unknown): a is string => typeof a === 'string' && /^\d{4}-\d\d-\d\d$/.test(a);
const NAV = ['ArrowLeft', 'ArrowRight', 'ArrowUp', 'ArrowDown', 'Home', 'End', 'PageUp', 'PageDown'];

/** Répétitions proposées ; « + » garde la règle d'un événement importé quand elle n'est pas dans la liste. */
const REPEATS: [string, string][] = [['', 'Une seule fois'], ['day', 'Chaque jour'], ['work', 'Du lundi au vendredi'], ['week', 'Chaque semaine'], ['month', 'Chaque mois'], ['year', 'Chaque année']];
const repeatKey = (e: CalEvent): string => !e.repeat ? '' : (e.every ?? 1) > 1 ? '+' : e.repeat !== 'week' || !e.days?.length ? e.repeat
  : [...e.days].sort().join('') === '01234' ? 'work' : e.days.length === 1 && e.days[0] === (parseDay(e.date).getDay() + 6) % 7 ? 'week' : '+';
const frDay = (k: string): string => parseDay(k).toLocaleDateString('fr-FR', { day: 'numeric', month: 'long' });

/** Calendrier : grille du mois, événements du jour choisi (répétitions comprises), rappels, import et export .ics. */
export function initCal(w: Win, arg?: unknown): void {
  let sel = isDay(arg) ? arg : dayKey(new Date());
  let month = parseDay(sel); month.setDate(1);
  w.body.innerHTML = `<div class="cl"><section class="cl-m"><div class="cl-h"><b aria-live="polite"></b><button data-a="prev" aria-label="Mois précédent">‹</button><button data-a="today">Aujourd’hui</button><button data-a="next" aria-label="Mois suivant">›</button><span class="sep"></span><button data-a="imp" title="Ajouter les événements d’un fichier .ics">Importer…</button><button data-a="exp" title="Enregistrer tous les événements dans un fichier .ics">Exporter</button></div><div class="cl-g" role="grid" aria-label="Jours du mois"></div></section>
  <aside class="cl-s"><h3></h3><ul></ul><form><b class="fh" hidden>Modifier l’événement</b><label class="fd" hidden>Date <input name="d" type="date"></label><input name="t" placeholder="Nouvel événement" aria-label="Titre de l’événement" maxlength="80" required><div class="two"><input name="h" type="time" aria-label="Heure (facultatif)"><select name="r" aria-label="Rappel">${REMINDERS.map(([v, l], i) => `<option value="${v ?? ''}" ${i === 3 ? 'selected' : ''}>${l}</option>`).join('')}</select></div><select name="p" aria-label="Répétition">${REPEATS.map(([v, l]) => `<option value="${v}">${l}</option>`).join('')}</select><label class="fu" hidden title="Dernier jour (facultatif)">Jusqu’au <input name="u" type="date"></label><div class="fb"><button class="pri">Ajouter</button><button type="button" data-cancel hidden>Annuler</button><button type="button" data-series class="danger" hidden>Supprimer</button></div></form></aside></div>`;
  const grid = $('.cl-g', w.body), side = $('.cl-s', w.body), form = $<HTMLFormElement>('form', w.body);
  const F = <T extends HTMLElement = HTMLInputElement>(n: string) => $<T>(`[name=${n}]`, form);
  let editing: string | null = null;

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
      ? list.map(e => `<li class="${e.id === editing ? 'on' : ''}"><button class="ed" data-ed="${e.id}" title="Modifier">${esc(e.title)}<small>${e.time || 'Toute la journée'}${e.to ? ` · du ${frDay(e.date)} au ${frDay(e.to)}` : ''}${e.remind != null ? ' · ' + remindText(e.remind).toLowerCase() : ''}${e.repeat ? `<br>↻ ${repeatText(e)}` : ''}</small></button><button data-del="${e.id}" aria-label="Supprimer « ${esc(e.title)} »">✕</button></li>`).join('')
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
  /** Remplit le formulaire avec un événement à modifier, ou le vide. */
  const edit = (e: CalEvent | null) => {
    editing = e?.id ?? null;
    form.reset(); F<HTMLSelectElement>('r').selectedIndex = 3;
    form.querySelectorAll('option[data-x]').forEach(o => o.remove());
    if (e) {
      const extra = (n: string, v: string, l: string) => { const s = F<HTMLSelectElement>(n); if (![...s.options].some(o => o.value === v)) { const o = new Option(l, v); o.dataset.x = ''; s.add(o); } s.value = v; };
      F('t').value = e.title; F('h').value = e.time; F('d').value = e.date; F('u').value = e.until ?? '';
      extra('r', String(e.remind ?? ''), remindText(e.remind)); extra('p', repeatKey(e), repeatText({ ...e, until: undefined }));
    }
    $('.fh', form).hidden = $('.fd', form).hidden = $('[data-cancel]', form).hidden = $('[data-series]', form).hidden = !e;
    F('d').required = !!e;
    $('.pri', form).textContent = e ? 'Enregistrer' : 'Ajouter';
    $('[data-series]', form).textContent = e?.repeat ? 'Supprimer la série' : 'Supprimer';
    F('p').onchange!(new Event('change'));
    r(); if (e) F('t').focus();
  };
  F('p').onchange = () => { $('.fu', form).hidden = !F('p').value; };
  const bringIcs = (src: string, name: string) => {
    try {
      const got = parseIcs(src);
      if (!got.events.length) { toast('Aucun événement', `« ${name} » est vide.`); return; }
      ask(w.el, `Ajouter ${got.events.length} événement${got.events.length > 1 ? 's' : ''} de « ${name} » au calendrier ?`, null, () => {
        const now = new Date(), m = mergeEvents(loadEvents(), got.events.map(e => skipPast(e, now)));
        changeEvents(m.events, `Import de « ${name} » dans le calendrier`);
        toast('Calendrier importé', [m.added && `${m.added} ajouté${m.added > 1 ? 's' : ''}`, m.updated && `${m.updated} mis à jour`].filter(Boolean).join(', ') + '.'
          + (got.partial ? ` ${got.partial} répétition${got.partial > 1 ? 's' : ''} trop particulière${got.partial > 1 ? 's' : ''} : seule la première date est gardée.` : ''));
      });
    } catch (e) { toast('Import impossible', (e as Error).message, 'error'); }
  };
  const openIcs = (p: Path) => { w.arg = undefined; fs().readBytes(p).then(b => bringIcs(new TextDecoder().decode(b), p.at(-1)!), e => toast('Lecture impossible', (e as Error).message, 'error')); };
  const exportIcs = async () => {
    const evs = loadEvents(), dir = fs().special.documents;
    if (!evs.length) { toast('Rien à exporter', 'Le calendrier est vide.'); return; }
    try {
      const n = await freeName(dir, 'Calendrier', '.ics');
      await fs().writeText([...dir, n], toIcs(evs));
      toast('Calendrier exporté', `« ${n} » dans Documents. Cliquez pour l’afficher.`, 'notif', () => openApp('files', dir));
    } catch (e) { toast('Export impossible', (e as Error).message, 'error'); }
  };
  w.reopen = a => { if (isDay(a)) pick(a); else if (Array.isArray(a)) openIcs(a as Path); };
  if (Array.isArray(arg)) openIcs(arg as Path);
  $('.cl-h', w.body).onclick = e => {
    const a = (e.target as Element).closest<HTMLElement>('[data-a]')?.dataset.a;
    if (a === 'prev') month = new Date(month.getFullYear(), month.getMonth() - 1, 1);
    if (a === 'next') month = new Date(month.getFullYear(), month.getMonth() + 1, 1);
    if (a === 'exp') { void exportIcs(); return; }
    if (a === 'imp') {
      const i = document.createElement('input');
      i.type = 'file'; i.accept = '.ics,text/calendar';
      i.onchange = () => { const f = i.files?.[0]; if (f) f.text().then(t => bringIcs(t, f.name)); };
      i.click(); return;
    }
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
    const t = (e.target as Element).closest<HTMLElement>('[data-del],[data-ed],[data-cancel],[data-series]'); if (!t) return;
    if ('cancel' in t.dataset) return edit(null);
    const id = t.dataset.del ?? t.dataset.ed ?? editing, ev = loadEvents().find(x => x.id === id); if (!ev) return;
    if (t.dataset.ed) return edit(ev);
    // Une date d'une série : elle seule est retirée. La série entière se supprime depuis « Modifier ».
    const one = !!t.dataset.del && !!ev.repeat;
    let day = sel; while (one && day > ev.date && !startsOn(ev, day)) day = addDays(day, -1);
    ask(w.el, one ? `Supprimer « ${ev.title} » du ${frDay(day)} seulement ? Pour toute la série, ouvrez l’événement.` : `Supprimer ${ev.repeat ? 'toute la série' : 'l’événement'} « ${ev.title} » ?`, null, () => {
      if (editing === id && !one) edit(null);
      changeEvents(one ? loadEvents().map(x => (x.id === id ? { ...x, skip: [...(x.skip ?? []), day] } : x)) : loadEvents().filter(x => x.id !== id), `Événement « ${ev.title} » supprimé`);
    });
  };
  form.onsubmit = e => {
    e.preventDefault();
    const f = new FormData(form), title = String(f.get('t') || '').trim();
    if (!title) return;
    const rv = String(f.get('r')), rep = String(f.get('p')), old = editing ? loadEvents().find(x => x.id === editing) : undefined;
    const ev: CalEvent = { ...old, id: old?.id ?? newId(), date: old ? String(f.get('d')) : sel, time: String(f.get('h') || ''), title, remind: rv === '' ? null : +rv };
    // La durée d'un événement de plusieurs jours suit son déplacement.
    if (old?.to) ev.to = addDays(old.to, Math.round((parseDay(ev.date).getTime() - parseDay(old.date).getTime()) / 86_400_000));
    if (rep !== '+') {
      delete ev.repeat; delete ev.every; delete ev.days;
      if (rep === 'work') { ev.repeat = 'week'; ev.days = [0, 1, 2, 3, 4]; } else if (rep) ev.repeat = rep as CalEvent['repeat'];
    }
    delete ev.until;
    const until = String(f.get('u') || '');
    if (ev.repeat && until) { if (until < ev.date) { toast('Date de fin avant le début', 'Choisissez un dernier jour après le premier.'); return; } ev.until = until; }
    if (!ev.repeat) delete ev.skip;
    const next = skipPast(ev);
    if (old) sel = ev.date;
    changeEvents(old ? loadEvents().map(x => (x.id === old.id ? next : x)) : [...loadEvents(), next], `Événement « ${title} » ${old ? 'modifié' : 'ajouté'}`);
    edit(null);
    if (old) pick(sel);
  };
  r();
}
