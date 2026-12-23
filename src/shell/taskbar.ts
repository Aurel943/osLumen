import { $ } from '../core/dom';
import { on } from '../core/bus';
import { curDesk, deskCount, deskWins, getActive, getApps, ico, openApp, minimize, restore, close } from '../wm/wm';
import { menu, type MenuItem } from './contextmenu';
import { esc } from '../core/dom';
import { EXT, deskExt, extAction, extHere, extToDesk, lastExt, onDeskExt, TOPS, type ExtWin } from '../system/extwin';
import { letterIco } from '../system/launcher';
import { WEB, webAction, lastWeb, openWeb } from '../system/webwin';
import { inTauri } from '../core/env';
import { toggleTaskView } from './taskview';

/** Applis toujours présentes dans la barre des tâches. */
export const PINNED = ['files', 'web', 'store', 'notes', 'calc', 'paint', 'term', 'settings'];

/** Boutons de la barre : épinglés puis applis ouvertes ; point sous les applis lancées, trait sous l'active. */
export function renderBar(): void {
  // Comme sur les autres bureaux : seules les fenêtres du bureau virtuel affiché.
  const APPS = getApps(), ws = deskWins(), active = getActive();
  const ids = [...PINNED, ...new Set(ws.map(w => w.app).filter(a => !PINNED.includes(a)))];
  $('#apps').innerHTML = ids.map(a => {
    const mine = ws.filter(w => w.app === a);
    // Navigateur de l'appli de bureau : ses fenêtres sont natives (WEB), pas des fenêtres Lumen.
    const cls = a === 'web' && WEB.length ? (WEB.some(w => w.active) ? 'run act' : 'run')
      : mine.length ? (active && mine.includes(active) ? 'run act' : 'run') : '';
    return `<button class="tbtn ${cls}" data-app="${a}" title="${APPS[a].n}" aria-label="${APPS[a].n}">${ico(a, 26)}<i></i></button>`;
  }).join('') + extButtons();
}

/** Menu d'une fenêtre d'une autre appli : barre des tâches et vue des tâches. */
export function extMenu(w: ExtWin): MenuItem[] {
  const it: MenuItem[] = [[w.hidden ? 'Afficher' : 'Mettre au premier plan', () => extAction(w, 'activate')], ['Réduire', () => extAction(w, 'minimize')], '-'];
  for (let i = 0; i < deskCount(); i++) if (i !== (w.desk < 0 ? curDesk() : w.desk)) it.push([`Déplacer vers le bureau ${i + 1}`, () => extToDesk(w, i)]);
  if (deskCount() < 8) it.push(['Déplacer vers un nouveau bureau', () => extToDesk(w, deskCount())]);
  it.push('-', ['Fermer la fenêtre', () => extAction(w, 'close')]);
  return it;
}
/** Icône d'une fenêtre d'une autre appli. */
export const extIco = (w: ExtWin, s: number): string => w.icon ? `<span class="ico ext" style="width:${s}px;height:${s}px"><img src="${esc(w.icon)}" alt=""></span>` : letterIco(w.class || w.title, s);

/** Fenêtres des autres applis (session Lumen OS sur Linux), après celles de Lumen. */
function extButtons(): string {
  const l = deskExt();
  if (!l.length) return '';
  const anyActive = l.some(w => w.active);
  return '<span class="tsep" aria-hidden="true"></span>' + l.map(w => {
    const act = !w.hidden && (w.active || (!anyActive && w.id === lastExt()));
    return `<button class="tbtn run ${act ? 'act' : ''} ${w.hidden ? 'hid' : ''}" data-ext="${w.id}" title="${esc(w.title)}" aria-label="${esc(w.title)}">${extIco(w, 26)}<i></i></button>`;
  }).join('');
}

/** Réduit toutes les fenêtres du bureau affiché, celles des autres applis comprises. */
export function showDesktop(): void {
  if (extHere()) TOPS.filter(w => onDeskExt(w) && !w.hidden).forEach(w => extAction(w, 'minimize'));
  deskWins().forEach(minimize);
}

export function initTaskbar(): void {
  const apps = $('#apps');
  // Clic : ouvrir, réduire/ramener, ou passer à la fenêtre suivante de l'appli.
  apps.onclick = e => {
    const x = (e.target as Element).closest<HTMLElement>('[data-ext]');
    if (x) {
      const w = EXT.find(v => v.id === +x.dataset.ext!); if (!w) return;
      extAction(w, !w.hidden && w.id === lastExt() ? 'minimize' : 'activate');
      return;
    }
    const b = (e.target as Element).closest<HTMLElement>('[data-app]'); if (!b) return;
    const a = b.dataset.app!, ws = deskWins().filter(w => w.app === a), active = getActive();
    if (a === 'web' && WEB.length) {
      const act = WEB.find(w => w.active);
      if (WEB.length === 1) webAction(WEB[0], act ? 'minimize' : 'show');
      else webAction(act ? WEB[(WEB.indexOf(act) + 1) % WEB.length] : WEB.find(w => w.label === lastWeb()) ?? WEB[0], 'show');
      return;
    }
    if (!ws.length) { openApp(a); return; }
    if (ws.length === 1) { const w = ws[0]; if (w === active && !w.el.classList.contains('min')) minimize(w); else restore(w); return; }
    restore(ws[(ws.indexOf(active!) + 1) % ws.length]);
  };
  apps.oncontextmenu = e => {
    const x = (e.target as Element).closest<HTMLElement>('[data-ext]');
    if (x) {
      e.preventDefault();
      const w = EXT.find(v => v.id === +x.dataset.ext!); if (!w) return;
      menu(e.clientX, e.clientY, extMenu(w));
      return;
    }
    const b = (e.target as Element).closest<HTMLElement>('[data-app]'); if (!b) return;
    e.preventDefault();
    const a = b.dataset.app!, ws = deskWins().filter(w => w.app === a), APPS = getApps();
    const it: MenuItem[] = [[APPS[a].single && ws.length ? 'Afficher' : 'Nouvelle fenêtre', () => openApp(a)]];
    if (a === 'web' && inTauri()) it.push(['Nouvelle fenêtre de navigation privée', () => openWeb(undefined, true)]);
    if (a === 'web' && WEB.length) {
      it.push('-', ...WEB.map((w): MenuItem => [w.title.length > 40 ? w.title.slice(0, 39) + '…' : w.title, () => webAction(w, 'show')]));
      it.push('-', [WEB.length > 1 ? 'Fermer toutes les fenêtres' : 'Fermer la fenêtre', () => [...WEB].forEach(w => webAction(w, 'close'))]);
    }
    if (ws.length) it.push('-', [ws.length > 1 ? 'Fermer toutes les fenêtres' : 'Fermer la fenêtre', () => ws.forEach(close)]);
    menu(e.clientX, e.clientY, it);
  };
  $('#bar').addEventListener('contextmenu', e => {
    if ((e.target as Element).closest('[data-app]')) return;
    e.preventDefault();
    menu(e.clientX, e.clientY, [['Réduire toutes les fenêtres', showDesktop], ['Vue des tâches', () => toggleTaskView()], ['Paramètres', () => openApp('settings')]]);
  });
  on('wm:change', renderBar);
  on('ext:change', renderBar);
  on('desk', renderBar);
  $('#tvb').onclick = () => toggleTaskView();
}
