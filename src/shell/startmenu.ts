import { $, esc } from '../core/dom';
import { fs, type Entry, type Path } from '../fs';
import { getRecent } from '../fs/recent';
import { getApps, ico, openApp } from '../wm/wm';
import { openFile } from '../apps/openFile';
import { fileIco } from '../apps/fileIcon';
import { closePanels } from './panelBase';
import { menu } from './contextmenu';
import { lock, sleep, reboot } from './session';

const row = (p: Path, e: Entry, where: string) =>
  `<button class="row1" data-p="${esc(JSON.stringify(p))}">${fileIco(e, 32)}<span><b>${esc(p.at(-1))}</b><small>${esc(where)}</small></span></button>`;
/** Chemins existants, avec leur description. */
const withStat = async (ps: Path[]): Promise<[Path, Entry][]> =>
  (await Promise.all(ps.map(async p => [p, await fs().stat(p)] as const))).filter((x): x is [Path, Entry] => !!x[1]);

let token = 0;
/** Menu Démarrer : applis épinglées et fichiers récents, ou résultats de recherche quand on tape. */
export async function renderMenu(): Promise<void> {
  const t = ++token, APPS = getApps();
  const q = $<HTMLInputElement>('#q').value.trim().toLowerCase();
  $('#home').hidden = !!q; $('#res').hidden = !q;
  const vis = Object.keys(APPS).filter(a => !APPS[a].hidden);
  if (!q) {
    $('#pins').innerHTML = vis.map(a => `<button class="pin" data-app="${a}">${ico(a, 36)}<span>${APPS[a].n}</span></button>`).join('');
    const rs = await withStat(getRecent());
    if (t !== token) return;
    $('#recent').innerHTML = rs.length
      ? rs.map(([p, e]) => row(p, e, p.slice(0, -1).join(' / '))).join('')
      : '<p class="mempty">Les fichiers que vous ouvrez apparaîtront ici.</p>';
    return;
  }
  const apps = vis.filter(a => APPS[a].n.toLowerCase().includes(q)).map(a => `<button class="row1" data-app="${a}">${ico(a, 32)}<span><b>${APPS[a].n}</b><small>Application</small></span></button>`);
  const found = await withStat(await fs().search(q, 12).catch(() => []));
  if (t !== token) return;
  const files = found.map(([p, e]) => row(p, e, p.slice(0, -1).join(' / ') || 'Ce PC'));
  $('#mres').innerHTML = [...apps, ...files].join('') || '<p class="mempty">Aucun résultat.</p>';
}

export function initStartMenu(): void {
  const q = $<HTMLInputElement>('#q');
  q.oninput = () => { renderMenu(); };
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
