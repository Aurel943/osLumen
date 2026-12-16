import { $, esc } from '../core/dom';
import { fsRoot, node } from '../fs/state';
import { walk } from '../fs/tree';
import { getRecent } from '../fs/recent';
import { getApps, ico, openApp } from '../wm/wm';
import { openFile } from '../apps/openFile';
import { fileIco } from '../apps/fileIcon';
import { closePanels } from './panelBase';
import { menu } from './contextmenu';
import { lock, sleep, reboot } from './session';

/** Menu Démarrer : applis épinglées et fichiers récents, ou résultats de recherche quand on tape. */
export function renderMenu(): void {
  const APPS = getApps();
  const q = $<HTMLInputElement>('#q').value.trim().toLowerCase();
  $('#home').hidden = !!q; $('#res').hidden = !q;
  const vis = Object.keys(APPS).filter(a => !APPS[a].hidden);
  if (!q) {
    $('#pins').innerHTML = vis.map(a => `<button class="pin" data-app="${a}">${ico(a, 36)}<span>${APPS[a].n}</span></button>`).join('');
    const rs = getRecent().filter(p => node(p));
    $('#recent').innerHTML = rs.length
      ? rs.map(p => `<button class="row1" data-p="${esc(JSON.stringify(p))}">${fileIco(node(p)!, 32)}<span><b>${esc(p.at(-1))}</b><small>${esc(p.slice(0, -1).join(' / '))}</small></span></button>`).join('')
      : '<p class="mempty">Les fichiers que vous ouvrez apparaîtront ici.</p>';
    return;
  }
  const apps = vis.filter(a => APPS[a].n.toLowerCase().includes(q)).map(a => `<button class="row1" data-app="${a}">${ico(a, 32)}<span><b>${APPS[a].n}</b><small>Application</small></span></button>`);
  const files = walk(fsRoot(), [], []).filter(p => p.at(-1)!.toLowerCase().includes(q)).slice(0, 12)
    .map(p => `<button class="row1" data-p="${esc(JSON.stringify(p))}">${fileIco(node(p)!, 32)}<span><b>${esc(p.at(-1))}</b><small>${esc(p.slice(0, -1).join(' / ') || 'Ce PC')}</small></span></button>`);
  $('#mres').innerHTML = [...apps, ...files].join('') || '<p class="mempty">Aucun résultat.</p>';
}

export function initStartMenu(): void {
  const q = $<HTMLInputElement>('#q');
  q.oninput = renderMenu;
  q.onkeydown = e => { if (e.key === 'Enter') { const f = $('#mres [data-app],#mres [data-p]'); f && f.click(); } };
  $('#menu').addEventListener('click', e => {
    const b = (e.target as Element).closest<HTMLElement>('[data-app],[data-p]'); if (!b) return;
    closePanels();
    if (b.dataset.app) openApp(b.dataset.app); else openFile(JSON.parse(b.dataset.p!));
  });
  $('#usr').onclick = () => openApp('settings');
  $('#pw').onclick = e => {
    const r = (e.currentTarget as HTMLElement).getBoundingClientRect();
    menu(r.left - 150, r.top - 140, [['Verrouiller', lock], ['Mettre en veille', sleep], ['Redémarrer', reboot]]);
  };
}
