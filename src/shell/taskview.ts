/**
 * Vue des tâches : les bureaux virtuels et leurs fenêtres. Cliquer un bureau l'affiche, cliquer une fenêtre
 * l'active ; une fenêtre se déplace vers un autre bureau en la glissant dessus ou par son menu (clic droit).
 * Ctrl + Alt + Tab ou le bouton de la barre des tâches ; Échap ferme.
 */
import './taskview.css';
import { esc, h } from '../core/dom';
import { on } from '../core/bus';
import { W, addDesk, close, curDesk, deskCount, deskWins, focus, getApps, ico, moveToDesk, removeDesk, restore, switchDesk, type Win } from '../wm/wm';
import { menu, type MenuItem } from './contextmenu';
import { closePanels } from './panelBase';

let el: HTMLElement | null = null;
/** Bureau dont les fenêtres sont montrées (survol d'un bureau). */
let shown = 0, dragging = false;

export const taskViewOpen = (): boolean => !!el;

export function closeTaskView(): void {
  el?.remove(); el = null;
  document.querySelector('#tvb')?.setAttribute('aria-expanded', 'false');
}

const winCard = (w: Win): string => {
  const A = getApps()[w.app], t = w.el.querySelector('.tt')?.textContent || A?.n || w.app;
  return `<button class="tv-w" data-w="${w.id}" draggable="true" title="${esc(t)}">${ico(w.app, 40)}<span>${esc(t)}</span>${w.el.classList.contains('min') ? '<small>réduite</small>' : ''}</button>`;
};

function render(): void {
  if (!el) return;
  const n = deskCount(), cur = curDesk();
  if (shown >= n) shown = cur;
  const desks = Array.from({ length: n }, (_, i) => {
    const ws = deskWins(i);
    return `<div class="tv-d ${i === cur ? 'cur' : ''} ${i === shown ? 'sel' : ''}" data-d="${i}">
      <button class="tv-go" data-go="${i}" aria-label="Afficher le bureau ${i + 1}${i === cur ? ' (affiché)' : ''}"><b>Bureau ${i + 1}</b><span class="tv-ic">${ws.slice(0, 6).map(w => ico(w.app, 18)).join('') || '<small>vide</small>'}</span></button>
      ${n > 1 ? `<button class="tv-rm" data-rm="${i}" title="Fermer ce bureau" aria-label="Fermer le bureau ${i + 1} (ses fenêtres vont sur le bureau voisin)">×</button>` : ''}
    </div>`;
  }).join('');
  const ws = deskWins(shown);
  el.innerHTML = `<div class="tv-in" role="dialog" aria-label="Vue des tâches">
    <h2>Bureau ${shown + 1} <small>${ws.length ? `${ws.length} fenêtre${ws.length > 1 ? 's' : ''}` : 'aucune fenêtre'}</small></h2>
    <div class="tv-ws">${ws.map(winCard).join('') || '<p class="tv-empty">Aucune fenêtre sur ce bureau. Ouvrez une appli après l’avoir affiché, ou glissez ici une fenêtre d’un autre bureau.</p>'}</div>
    <div class="tv-ds" aria-label="Bureaux virtuels">${desks}<button class="tv-add" data-add aria-label="Nouveau bureau"><span>+</span>Nouveau bureau</button></div>
    <p class="tv-help">Glissez une fenêtre sur un bureau pour l’y déplacer</p>
  </div>`;
}

function winMenu(w: Win, x: number, y: number): void {
  const n = deskCount(), d = w.desk ?? 0;
  const items: MenuItem[] = [['Afficher', () => { closeTaskView(); restore(w); focus(w); }]];
  items.push('-');
  for (let i = 0; i < n; i++) if (i !== d) items.push([`Déplacer vers le bureau ${i + 1}`, () => { moveToDesk(w, i); render(); }]);
  items.push(['Déplacer vers un nouveau bureau', () => { moveToDesk(w, addDesk()); render(); }], '-', ['Fermer la fenêtre', () => { close(w); render(); }]);
  menu(x, y, items);
}

export function openTaskView(): void {
  if (el) return;
  closePanels();
  shown = curDesk();
  el = h('div', '', '');
  el.id = 'tview';
  document.body.append(el);
  document.querySelector('#tvb')?.setAttribute('aria-expanded', 'true');
  render();
  el.addEventListener('click', e => {
    const t = e.target as Element;
    const b = t.closest<HTMLElement>('button');
    if (!b) { if (!t.closest('.tv-ws,.tv-ds,h2')) closeTaskView(); return; }
    const d = b.dataset;
    if (d.go !== undefined) { switchDesk(+d.go); closeTaskView(); return; }
    if (d.rm !== undefined) { removeDesk(+d.rm); render(); return; }
    if ('add' in d) { shown = addDesk(); render(); return; }
    if (d.w && W[d.w]) { const w = W[d.w]; closeTaskView(); restore(w); focus(w); }
  });
  el.addEventListener('contextmenu', e => {
    const b = (e.target as Element).closest<HTMLElement>('[data-w]'); if (!b || !W[b.dataset.w!]) return;
    e.preventDefault(); winMenu(W[b.dataset.w!], e.clientX, e.clientY);
  });
  el.addEventListener('pointerover', e => {
    // Pas pendant un glisser-déposer : redessiner ferait perdre la fenêtre glissée.
    if (dragging || e.buttons) return;
    const d = (e.target as Element).closest<HTMLElement>('.tv-d');
    if (d && +d.dataset.d! !== shown) { shown = +d.dataset.d!; render(); }
  });
  // Glisser une fenêtre sur un bureau.
  el.addEventListener('dragstart', e => { const b = (e.target as Element).closest<HTMLElement>('[data-w]'); if (b) { dragging = true; e.dataTransfer!.setData('text/x-lumen-win', b.dataset.w!); } });
  el.addEventListener('dragend', () => { dragging = false; });
  el.addEventListener('dragover', e => { const d = (e.target as Element).closest('.tv-d,.tv-add'); if (d) { e.preventDefault(); d.classList.add('drop'); } });
  el.addEventListener('dragleave', e => (e.target as Element).closest('.tv-d,.tv-add')?.classList.remove('drop'));
  el.addEventListener('drop', e => {
    const d = (e.target as Element).closest<HTMLElement>('.tv-d,.tv-add'), id = e.dataTransfer!.getData('text/x-lumen-win');
    dragging = false;
    if (!d || !W[id]) return;
    e.preventDefault();
    moveToDesk(W[id], d.classList.contains('tv-add') ? addDesk() : +d.dataset.d!);
    render();
  });
  el.addEventListener('keydown', e => { if (e.key === 'Escape') { e.stopPropagation(); closeTaskView(); } }, true);
  el.querySelector<HTMLElement>('.tv-w,.tv-go')?.focus();
}

export function toggleTaskView(): void { if (el) closeTaskView(); else openTaskView(); }

export function initTaskView(): void {
  on('wm:change', render);
  on('desk', () => {
    render();
    const b = document.querySelector('#tvb');
    b?.setAttribute('aria-label', deskCount() > 1 ? `Vue des tâches (bureau ${curDesk() + 1} sur ${deskCount()})` : 'Vue des tâches');
    b?.classList.toggle('multi', deskCount() > 1);
    const n = b?.querySelector('i'); if (n) n.textContent = deskCount() > 1 ? String(curDesk() + 1) : '';
  });
}
