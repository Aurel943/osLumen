import { $ } from '../core/dom';
import { W, close, getActive, openApp } from '../wm/wm';
import { closePanels } from './panelBase';
import { toast } from './toast';

let greeted = false;

export function unlock(): void {
  const l = $('#lock'); if (l.classList.contains('up')) return;
  l.classList.add('up');
  if (!greeted) { greeted = true; setTimeout(() => toast('Bienvenue sur Lumen OS', 'Double-cliquez une icône ou ouvrez le menu Démarrer.'), 600); }
}
export function lock(): void { closePanels(); $('#lock').classList.remove('up'); }
export function sleep(): void { closePanels(); $('#sleep').hidden = false; }
/** Ferme toutes les fenêtres (sans demander), écran de démarrage, puis verrouillage. */
export function reboot(): void {
  closePanels();
  Object.values(W).forEach(w => { w.canClose = null; close(w); });
  $('#boot').hidden = false;
  setTimeout(() => { $('#lock').classList.remove('up'); $('#boot').hidden = true; }, 1800);
}

export function initSession(): void {
  $('#lock').onclick = unlock;
  $('#sleep').onclick = () => { $('#sleep').hidden = true; lock(); };
  addEventListener('keydown', e => {
    if (!$('#sleep').hidden) { $('#sleep').hidden = true; lock(); return; }
    if (!$('#lock').classList.contains('up')) { if (!$('#boot').hidden) return; unlock(); return; }
    if (e.key === 'Escape') { closePanels(); $('#ctx').hidden = true; return; }
    if (e.ctrlKey && e.altKey && e.key.toLowerCase() === 't') { e.preventDefault(); openApp('term'); return; }
    if ((e.target as Element).matches('input,textarea')) return;
    const a = getActive();
    a && !a.el.classList.contains('min') && a.onkey && a.onkey(e);
  });
}
