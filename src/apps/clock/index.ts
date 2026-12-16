import './clock.css';
import { $ } from '../../core/dom';
import type { Win } from '../../wm/wm';
import { toast } from '../../shell/toast';
import { timer } from './timer';

const f = (ms: number) => {
  const m = Math.floor(ms / 60000), s = Math.floor(ms / 1000) % 60, d = Math.floor(ms / 100) % 10;
  return `${String(m).padStart(2, '0')}:${String(s).padStart(2, '0')},${d}`;
};

/** Horloge : heure, chronomètre avec tours, minuteur (la fin est signalée par l'horloge système). */
export function initClock(w: Win): void {
  w.body.innerHTML = `<div class="ck"><div class="big"></div><div class="dt"></div><h3>Chronomètre</h3><div class="chr">00:00,0</div><div class="row"><button data-a="go" class="pri">Démarrer</button><button data-a="lap">Tour</button><button data-a="rst">Remettre à zéro</button></div><ol class="laps"></ol><h3>Minuteur</h3><div class="row"><input type="number" min="1" max="180" value="5" aria-label="Minutes"> min <button data-a="tm" class="pri">Lancer</button><button data-a="tx">Annuler</button><span class="tml"></span></div></div>`;
  const B = w.body;
  let run = false, acc = 0, t0 = 0, laps: string[] = [];
  const el = () => acc + (run ? Date.now() - t0 : 0);
  const tick = () => {
    const n = new Date();
    $('.big', B).textContent = n.toLocaleTimeString('fr-FR');
    $('.dt', B).textContent = n.toLocaleDateString('fr-FR', { weekday: 'long', day: 'numeric', month: 'long', year: 'numeric' });
    $('.chr', B).textContent = f(el());
    $('.tml', B).textContent = timer.end ? 'Il reste ' + f(timer.end - Date.now()).slice(0, 5) : '';
  };
  const iv = setInterval(tick, 100); w.onclose = () => clearInterval(iv);
  B.onclick = e => {
    const a = (e.target as Element).closest<HTMLElement>('[data-a]')?.dataset.a, go = $('[data-a=go]', B);
    if (a === 'go') { if (run) { acc += Date.now() - t0; run = false; go.textContent = 'Reprendre'; } else { t0 = Date.now(); run = true; go.textContent = 'Pause'; } }
    if (a === 'lap' && el() > 0) { laps.unshift(f(el())); $('.laps', B).innerHTML = laps.slice(0, 5).map((l, i) => `<li>Tour ${laps.length - i} — ${l}</li>`).join(''); }
    if (a === 'rst') { run = false; acc = 0; laps = []; $('.laps', B).innerHTML = ''; go.textContent = 'Démarrer'; }
    if (a === 'tm') { const m = Math.min(180, Math.max(1, +$<HTMLInputElement>('input', B).value || 5)); timer.end = Date.now() + m * 60000; toast('Minuteur lancé', m + ' min'); }
    if (a === 'tx') timer.end = 0;
    tick();
  };
  tick();
}
