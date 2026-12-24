/**
 * Vue des tâches : les bureaux virtuels et leurs fenêtres. Cliquer un bureau l'affiche, cliquer une fenêtre
 * l'active ; une fenêtre se déplace vers un autre bureau en la glissant dessus ou par son menu (clic droit).
 * Ctrl + Alt + Tab ou le bouton de la barre des tâches ; Échap ferme.
 */
import './taskview.css';
import { $$, esc, h } from '../core/dom';
import { emit, on } from '../core/bus';
import { W, addDesk, close, curDesk, deskCount, deskWins, focus, getApps, ico, moveToDesk, restore, switchDesk, type Win } from '../wm/wm';
import { espaceDe, leBureau, nomBureau } from '../settings/espaces';
import { editer, supprimer } from './espaces';
import { menu } from './contextmenu';
import { deskItems } from './winmenu';
import { voisinEcran } from './fleches';
import { poserApercu } from '../wm/apercu';
import { closePanels } from './panelBase';
import { EXT, extAction, extToDesk, onDeskExt, type ExtWin } from '../system/extwin';
import { extIco } from './applis';
import { extMenu } from './taskbar';

const pastille = (i: number): string => { const e = espaceDe(i); return e ? `<i class="pas" style="background:${e.couleur}"></i>` : ''; };

let el: HTMLElement | null = null;
/** Bureau dont les fenêtres sont montrées (survol d'un bureau). */
let shown = 0, dragging = false;

export const taskViewOpen = (): boolean => !!el;

export function closeTaskView(): void {
  if (!el) return;
  el.remove(); el = null; emit('taches:fin');
  document.querySelector('#tvb')?.setAttribute('aria-expanded', 'false');
}

const titre = (w: Win): string => w.el.querySelector('.tt')?.textContent || getApps()[w.app]?.n || w.app;
const winCard = (w: Win): string => {
  const t = esc(titre(w)), min = w.el.classList.contains('min');
  return `<div class="tv-c"><button class="tv-w" data-w="${w.id}" draggable="true" title="${t}"><span class="tv-t">${ico(w.app, 20)}<span>${t}</span>${min ? '<small>réduite</small>' : ''}</span></button><button class="tv-x" data-close="${w.id}" title="Fermer" aria-label="Fermer ${t}">✕</button></div>`;
};

const extCard = (w: ExtWin): string =>
  `<div class="tv-c"><button class="tv-w" data-x="${w.id}" draggable="true" title="${esc(w.title)}"><span class="tv-t">${extIco(w, 20)}<span>${esc(w.title)}</span>${w.hidden ? '<small>réduite</small>' : ''}</span><span class="tv-i">${extIco(w, 56)}</span></button></div>`;
/** Autres applis du bureau d ; une fenêtre présente sur tous les bureaux n'est montrée que sur celui qui est affiché. */
const exts = (d: number): ExtWin[] => EXT.filter(w => w.desk < 0 ? d === curDesk() : onDeskExt(w, d));

function render(): void {
  if (!el) return;
  const n = deskCount(), cur = curDesk();
  if (shown >= n) shown = cur;
  // Le clavier reste sur la même carte après un nouveau dessin.
  const a = document.activeElement as HTMLElement | null, garde = a && el.contains(a) ? ['data-w', 'data-x', 'data-go'].map(k => (a.hasAttribute(k) ? `[${k}="${a.getAttribute(k)}"]` : '')).join('') : '';
  const desks = Array.from({ length: n }, (_, i) => {
    const ics = [...deskWins(i).map(w => ico(w.app, 18)), ...exts(i).map(w => extIco(w, 18))];
    return `<div class="tv-d ${i === cur ? 'cur' : ''} ${i === shown ? 'sel' : ''}" data-d="${i}">
      <button class="tv-go" data-go="${i}" aria-label="Afficher ${esc(leBureau(i))}${i === cur ? ' (affiché)' : ''}"><b>${pastille(i)}${esc(nomBureau(i))}</b><span class="tv-ic">${ics.slice(0, 6).join('') || '<small>vide</small>'}</span></button>
      ${n > 1 ? `<button class="tv-rm" data-rm="${i}" title="${espaceDe(i) ? 'Supprimer cet espace' : 'Fermer ce bureau'}" aria-label="Fermer ${esc(leBureau(i))} (ses fenêtres vont sur le bureau voisin)">×</button>` : ''}
      <button class="tv-ed" data-ed="${i}" title="${espaceDe(i) ? 'Modifier cet espace' : 'Donner un nom à ce bureau'}" aria-label="${espaceDe(i) ? 'Modifier' : 'Nommer'} ${esc(leBureau(i))}"><svg viewBox="0 0 24 24"><path d="M4 20l1-4L16 5l3 3L8 19z"/></svg></button>
    </div>`;
  }).join('');
  const cartes = [...deskWins(shown).map(winCard), ...exts(shown).map(extCard)];
  el.innerHTML = `<div class="tv-in" role="dialog" aria-label="Vue des tâches">
    <h2>${esc(nomBureau(shown))} <small>${cartes.length ? `${cartes.length} fenêtre${cartes.length > 1 ? 's' : ''}` : 'aucune fenêtre'}</small></h2>
    <div class="tv-ws">${cartes.join('') || '<p class="tv-empty">Aucune fenêtre sur ce bureau. Ouvrez une appli après l’avoir affiché, ou glissez ici une fenêtre d’un autre bureau.</p>'}</div>
    <div class="tv-ds" aria-label="Bureaux virtuels">${desks}<button class="tv-add" data-add aria-label="Nouveau bureau"><span>+</span>Nouveau bureau</button><button class="tv-add" data-esp aria-label="Nouvel espace"><span>+</span>Nouvel espace…</button></div>
    <p class="tv-help">Glissez une fenêtre sur un bureau pour l’y déplacer · Suppr la ferme · Échap revient au bureau</p>
  </div>`;
  const ws = deskWins(shown), petit = ws.length > 6;
  for (const w of ws) poserApercu(el.querySelector<HTMLElement>(`[data-w="${w.id}"]`)!, w, petit ? 200 : 290, petit ? 130 : 190);
  if (garde) (el.querySelector<HTMLElement>(garde) ?? el.querySelector<HTMLElement>('.tv-w,.tv-go'))?.focus();
}

function menuDe(w: Win, x: number, y: number): void {
  menu(x, y, [['Afficher', () => { closeTaskView(); restore(w); focus(w); }], '-', ...deskItems(w, render), '-', ['Fermer la fenêtre', () => { close(w); render(); }, { k: 'Suppr' }]]);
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
    if (d.close) { const w = W[d.close]; if (!w) return; close(w); if (W[w.id]) { closeTaskView(); restore(w); } else render(); return; }
    if (d.go !== undefined) { switchDesk(+d.go); closeTaskView(); return; }
    if (d.rm !== undefined) { const n = +d.rm; if (espaceDe(n)) closeTaskView(); supprimer(n, render); return; }
    if (d.ed !== undefined) { closeTaskView(); void editer(+d.ed); return; }
    if ('esp' in d) { closeTaskView(); void editer(null); return; }
    if ('add' in d) { shown = addDesk(); render(); return; }
    if (d.x) { const w = EXT.find(v => v.id === +d.x!); closeTaskView(); if (w) { if (w.desk >= 0) switchDesk(w.desk); extAction(w, 'activate'); } return; }
    if (d.w && W[d.w]) { const w = W[d.w]; closeTaskView(); restore(w); focus(w); }
  });
  el.addEventListener('contextmenu', e => {
    const x = (e.target as Element).closest<HTMLElement>('[data-x]'), v = x && EXT.find(w => w.id === +x.dataset.x!);
    if (v) { e.preventDefault(); menu(e.clientX, e.clientY, extMenu(v)); return; }
    const b = (e.target as Element).closest<HTMLElement>('[data-w]'); if (!b || !W[b.dataset.w!]) return;
    e.preventDefault(); menuDe(W[b.dataset.w!], e.clientX, e.clientY);
  });
  el.addEventListener('pointerover', e => {
    // Pas pendant un glisser-déposer : redessiner ferait perdre la fenêtre glissée.
    if (dragging || e.buttons) return;
    const d = (e.target as Element).closest<HTMLElement>('.tv-d');
    if (d && +d.dataset.d! !== shown) { shown = +d.dataset.d!; render(); }
  });
  // Glisser une fenêtre sur un bureau.
  el.addEventListener('dragstart', e => { const b = (e.target as Element).closest<HTMLElement>('[data-w],[data-x]'); if (b) { dragging = true; e.dataTransfer!.setData('text/x-lumen-win', b.dataset.w ?? 'x' + b.dataset.x); } });
  el.addEventListener('dragend', () => { dragging = false; });
  el.addEventListener('dragover', e => { const d = (e.target as Element).closest('.tv-d,.tv-add'); if (d) { e.preventDefault(); d.classList.add('drop'); } });
  el.addEventListener('dragleave', e => (e.target as Element).closest('.tv-d,.tv-add')?.classList.remove('drop'));
  el.addEventListener('drop', e => {
    const d = (e.target as Element).closest<HTMLElement>('.tv-d,.tv-add'), id = e.dataTransfer!.getData('text/x-lumen-win');
    dragging = false;
    const x = id.startsWith('x') ? EXT.find(w => w.id === +id.slice(1)) : undefined;
    if (!d || !(x || W[id])) return;
    e.preventDefault();
    const n = d.classList.contains('tv-add') ? addDesk() : +d.dataset.d!;
    if (x) extToDesk(x, n); else moveToDesk(W[id], n);
    render();
  });
  el.addEventListener('keydown', e => { 
    if (e.key === 'Escape') { e.stopPropagation(); closeTaskView(); return; }
    const l = $$('button:not(.tv-x):not(.tv-rm):not(.tv-ed)', el!), a = document.activeElement as HTMLElement;
    if (/^Arrow/.test(e.key) && !e.ctrlKey && !e.altKey) { e.preventDefault(); e.stopPropagation(); (l.includes(a) ? voisinEcran(l, a, e.key) : l[0])?.focus(); }
    else if (e.key === 'Delete' && a?.dataset.w) { e.preventDefault(); e.stopPropagation(); a.parentElement!.querySelector<HTMLElement>('.tv-x')!.click(); }
  }, true);
  el.querySelector<HTMLElement>('.tv-w,.tv-go')?.focus();
}

export function toggleTaskView(): void { if (el) closeTaskView(); else openTaskView(); }

export function initTaskView(): void {
  on('wm:change', render); on('ext:change', () => { if (!dragging) render(); });
  on('desk', () => {
    render();
    const b = document.querySelector('#tvb');
    b?.setAttribute('aria-label', deskCount() > 1 ? `Vue des tâches (${nomBureau(curDesk())}, ${curDesk() + 1} sur ${deskCount()})` : 'Vue des tâches');
    b?.classList.toggle('multi', deskCount() > 1);
    const n = b?.querySelector('i'); if (n) n.textContent = deskCount() > 1 ? String(curDesk() + 1) : '';
  });
}
