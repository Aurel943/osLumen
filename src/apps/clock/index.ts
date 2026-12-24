import './clock.css';
import { $, $$, esc } from '../../core/dom';
import type { Win } from '../../wm/wm';
import { toast } from '../../shell/toast';
import { timer } from './timer';
import { newId } from '../calendar/events';
import { DAYS, arm, changeAlarms, daysText, loadAlarms } from './alarms';

const f = (ms: number) => {
  const m = Math.floor(ms / 60000), s = Math.floor(ms / 1000) % 60, d = Math.floor(ms / 100) % 10;
  return `${String(m).padStart(2, '0')}:${String(s).padStart(2, '0')},${d}`;
};

/** Horloge : heure, alarmes, chronomètre avec tours, minuteur (la fin est signalée par l'horloge système). */
export function initClock(w: Win): void {
  w.body.innerHTML = `<div class="ck"><div class="big"></div><div class="dt"></div><h3>Alarmes</h3><ul class="als"></ul><form class="alf"><div class="row"><input type="time" name="t" value="07:30" required aria-label="Heure de l’alarme"><input name="l" placeholder="Nom (facultatif)" maxlength="40" aria-label="Nom de l’alarme"><button class="pri">Ajouter</button></div><div class="row dys" role="group" aria-label="Jours de répétition">${DAYS.map((d, i) => `<label title="${d}"><input type="checkbox" name="d" value="${i}" aria-label="${d}"><span>${d[0].toUpperCase()}</span></label>`).join('')}</div><p class="mut">Sans jour choisi, elle sonne une seule fois. L’ordinateur doit être allumé et Lumen OS ouvert.</p></form><h3>Chronomètre</h3><div class="chr">00:00,0</div><div class="row"><button data-a="go" class="pri">Démarrer</button><button data-a="lap">Tour</button><button data-a="rst">Remettre à zéro</button></div><ol class="laps"></ol><h3>Minuteur</h3><div class="row"><input type="number" min="1" max="180" value="5" aria-label="Minutes"> min <button data-a="tm" class="pri">Lancer</button><button data-a="tx">Annuler</button><span class="tml"></span></div></div>`;
  const B = w.body;
  let run = false, acc = 0, t0 = 0, laps: string[] = [];
  const el = () => acc + (run ? Date.now() - t0 : 0);
  let shown = '';
  const alarms = () => {
    const l = loadAlarms().sort((a, b) => a.time.localeCompare(b.time)), k = JSON.stringify(l);
    if (k === shown) return;
    shown = k;
    $('.als', B).innerHTML = l.map(a => `<li class="${a.on ? '' : 'off'}"><b>${a.time}</b><span>${esc(a.label || 'Alarme')}<small>${daysText(a.days)}</small></span><button class="tg ${a.on ? 'on' : ''}" data-al="${a.id}" aria-label="Alarme de ${a.time}" aria-pressed="${a.on}"></button><button data-ax="${a.id}" aria-label="Supprimer l’alarme de ${a.time}">✕</button></li>`).join('');
  };
  $<HTMLFormElement>('.alf', B).onsubmit = e => {
    e.preventDefault();
    const fm = e.target as HTMLFormElement, d = new FormData(fm);
    changeAlarms([...loadAlarms(), arm({ id: newId(), time: String(d.get('t')), label: String(d.get('l') ?? '').trim(), days: d.getAll('d').map(Number), on: true })], `Alarme de ${d.get('t')} ajoutée`);
    $<HTMLInputElement>('[name=l]', fm).value = ''; $$<HTMLInputElement>('[name=d]', fm).forEach(i => { i.checked = false; });
    alarms();
  };
  /** N'écrit que ce qui change : la page n'est pas recalculée pour rien. */
  const mettre = (s: string, v: string) => { const e = $(s, B); if (e.textContent !== v) e.textContent = v; };
  let iv = 0;
  const tick = () => {
    clearTimeout(iv);
    alarms();
    const n = new Date(), jour = n.toLocaleDateString('fr-FR', { weekday: 'long', day: 'numeric', month: 'long', year: 'numeric' });
    mettre('.big', n.toLocaleTimeString('fr-FR'));
    mettre('.dt', jour[0].toUpperCase() + jour.slice(1));
    mettre('.chr', f(el()));
    mettre('.tml', timer.end ? 'Il reste ' + f(Math.max(0, timer.end - Date.now())).slice(0, 5) : '');
    // Dix fois par seconde seulement pour un chronomètre visible ; sinon, au changement de seconde.
    iv = window.setTimeout(tick, run && !w.el.classList.contains('min') ? 100 : 1005 - n.getMilliseconds());
  };
  w.onclose = () => clearTimeout(iv);
  w.onkey = e => { if (e.key === ' ' && !(e.target as Element).closest?.('button,input')) { e.preventDefault(); $('[data-a=go]', B).click(); } };
  B.onclick = e => {
    const al = (e.target as Element).closest<HTMLElement>('[data-al],[data-ax]')?.dataset;
    const cible = loadAlarms().find(x => x.id === (al?.al ?? al?.ax));
    if (al?.al && cible) { changeAlarms(loadAlarms().map(x => (x.id !== al.al ? x : x.on ? { ...x, on: false } : arm(x))), `Alarme de ${cible.time} ${cible.on ? 'coupée' : 'activée'}`); alarms(); return; }
    if (al?.ax && cible) { changeAlarms(loadAlarms().filter(x => x.id !== al.ax), `Alarme de ${cible.time} supprimée`); alarms(); return; }
    const a = (e.target as Element).closest<HTMLElement>('[data-a]')?.dataset.a, go = $('[data-a=go]', B);
    if (a === 'go') { if (run) { acc += Date.now() - t0; run = false; go.textContent = 'Reprendre'; } else { t0 = Date.now(); run = true; go.textContent = 'Pause'; } }
    if (a === 'lap' && el() > 0) { laps.unshift(f(el())); $('.laps', B).innerHTML = laps.slice(0, 5).map((l, i) => `<li>Tour ${laps.length - i} — ${l}</li>`).join(''); }
    if (a === 'rst') { run = false; acc = 0; laps = []; $('.laps', B).innerHTML = ''; go.textContent = 'Démarrer'; }
    if (a === 'tm') { const m = Math.min(180, Math.max(1, +$<HTMLInputElement>('[aria-label=Minutes]', B).value || 5)); timer.end = Date.now() + m * 60000; toast('Minuteur lancé', m + ' min'); }
    if (a === 'tx') timer.end = 0;
    tick();
  };
  tick();
}
