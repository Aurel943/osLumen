import { $ } from '../core/dom';
import { on } from '../core/bus';
import { W, getActive, getApps, ico, openApp, minimize, restore, close, winsOf } from '../wm/wm';
import { menu, type MenuItem } from './contextmenu';

/** Applis toujours présentes dans la barre des tâches. */
export const PINNED = ['files', 'store', 'notes', 'calc', 'paint', 'term', 'settings'];

/** Boutons de la barre : épinglés puis applis ouvertes ; point sous les applis lancées, trait sous l'active. */
export function renderBar(): void {
  const APPS = getApps(), ws = Object.values(W), active = getActive();
  const ids = [...PINNED, ...new Set(ws.map(w => w.app).filter(a => !PINNED.includes(a)))];
  $('#apps').innerHTML = ids.map(a => {
    const mine = ws.filter(w => w.app === a);
    const cls = mine.length ? (active && mine.includes(active) ? 'run act' : 'run') : '';
    return `<button class="tbtn ${cls}" data-app="${a}" title="${APPS[a].n}" aria-label="${APPS[a].n}">${ico(a, 26)}<i></i></button>`;
  }).join('');
}

export function initTaskbar(): void {
  const apps = $('#apps');
  // Clic : ouvrir, réduire/ramener, ou passer à la fenêtre suivante de l'appli.
  apps.onclick = e => {
    const b = (e.target as Element).closest<HTMLElement>('[data-app]'); if (!b) return;
    const a = b.dataset.app!, ws = winsOf(a), active = getActive();
    if (!ws.length) { openApp(a); return; }
    if (ws.length === 1) { const w = ws[0]; if (w === active && !w.el.classList.contains('min')) minimize(w); else restore(w); return; }
    restore(ws[(ws.indexOf(active!) + 1) % ws.length]);
  };
  apps.oncontextmenu = e => {
    const b = (e.target as Element).closest<HTMLElement>('[data-app]'); if (!b) return;
    e.preventDefault();
    const a = b.dataset.app!, ws = winsOf(a), APPS = getApps();
    const it: MenuItem[] = [[APPS[a].single && ws.length ? 'Afficher' : 'Nouvelle fenêtre', () => openApp(a)]];
    if (ws.length) it.push('-', [ws.length > 1 ? 'Fermer toutes les fenêtres' : 'Fermer la fenêtre', () => ws.forEach(close)]);
    menu(e.clientX, e.clientY, it);
  };
  $('#bar').addEventListener('contextmenu', e => {
    if ((e.target as Element).closest('[data-app]')) return;
    e.preventDefault();
    menu(e.clientX, e.clientY, [['Réduire toutes les fenêtres', () => Object.values(W).forEach(minimize)], ['Paramètres', () => openApp('settings')]]);
  });
  on('wm:change', renderBar);
}
