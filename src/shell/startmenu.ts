import { $, esc } from '../core/dom';
import { fs, showPath, type Entry, type Path } from '../fs';
import { getRecent } from '../fs/recent';
import { getApps, ico, openApp } from '../wm/wm';
import { openFile } from '../apps/openFile';
import { fileIco } from '../apps/fileIcon';
import { closePanels } from './panelBase';
import { powerMenu } from './session';
import { installedApps, launchInstalled, letterIco } from '../system/launcher';
import { toast } from './toast';
import { inTauri } from '../core/env';
import { plier } from '../fs/texte';
import { S } from '../settings/state';

const appRow = (a: string, APPS = getApps()) => `<button class="row1" data-app="${a}">${ico(a, 32)}<span><b>${APPS[a].n}</b><small>Appli Lumen</small></span></button>`;
const instRow = (i: { id: number; name: string }) => `<button class="row1" data-inst="${i.id}">${letterIco(i.name, 32)}<span><b>${esc(i.name)}</b><small>Appli de l’ordinateur</small></span></button>`;
const row = (p: Path, e: Entry, where: string) =>
  `<button class="row1" data-p="${esc(JSON.stringify(p))}">${fileIco(e, 32)}<span><b>${esc(p.at(-1))}</b><small>${esc(where)}</small></span></button>`;
/** Chemins existants, avec leur description. */
const withStat = async (ps: Path[]): Promise<[Path, Entry][]> =>
  (await Promise.all(ps.map(async p => [p, await fs().stat(p)] as const))).filter((x): x is [Path, Entry] => !!x[1]);

let token = 0;
/** Menu Démarrer : applis épinglées et fichiers récents, ou résultats de recherche quand on tape. */
export async function renderMenu(): Promise<void> {
  const t = ++token, APPS = getApps();
  const q = plier($<HTMLInputElement>('#q').value.trim());
  const all = !q && !$('#all').hidden;
  $('#home').hidden = !!q || all; $('#res').hidden = !q;
  const vis = Object.keys(APPS).filter(a => !APPS[a].hidden);
  if (all) {
    const lumen = [...vis].sort((a, b) => APPS[a].n.localeCompare(APPS[b].n, 'fr')).map(a => appRow(a, APPS)).join('');
    $('#alist').innerHTML = `<p class="sec">Lumen OS</p>${lumen}` + (inTauri() ? '<p class="sec">Ordinateur</p><p class="mempty">Recherche des applis installées…</p>' : '');
    const inst = await installedApps();
    if (t !== token || !inTauri()) return;
    $('#alist').innerHTML = `<p class="sec">Lumen OS</p>${lumen}<p class="sec">Ordinateur · ${inst.length}</p>` + (inst.map(instRow).join('') || '<p class="mempty">Aucune appli trouvée.</p>');
    return;
  }
  if (!q) {
    $('#pins').innerHTML = vis.map(a => `<button class="pin" data-app="${a}">${ico(a, 36)}<span>${APPS[a].n}</span></button>`).join('');
    const rs = await withStat(getRecent());
    if (t !== token) return;
    $('#recent').innerHTML = rs.length
      ? rs.map(([p, e]) => row(p, e, showPath(p.slice(0, -1)))).join('')
      : '<p class="mempty">Les fichiers que vous ouvrez apparaîtront ici.</p>';
    return;
  }
  const apps = vis.filter(a => plier(APPS[a].n).includes(q) || (q.length > 2 && !!APPS[a].k?.includes(q))).map(a => appRow(a, APPS));
  const [found, inst] = await Promise.all([fs().search(q, 12).catch(() => []).then(withStat), installedApps()]);
  if (t !== token) return;
  const others = inst.filter(i => plier(i.name).includes(q)).slice(0, 8).map(instRow);
  const files = found.map(([p, e]) => row(p, e, showPath(p.slice(0, -1)) || 'Ce PC'));
  const brut = $<HTMLInputElement>('#q').value.trim();
  const web = `<button class="row1" data-app="web" data-arg="${esc(brut)}">${ico('web', 32)}<span><b>${esc(brut)}</b><small>Rechercher sur le web</small></span></button>`;
  $('#mres').innerHTML = [...apps, ...others, ...files, web].join('');
  const docs = $('#mdocs');
  if (!S.contenu || q.length < 3) { docs.innerHTML = ''; return; }
  // Une frappe rapide ne lance qu'une recherche.
  await new Promise(r => setTimeout(r, 180));
  if (t !== token) return;
  const noms = new Set(found.map(([p]) => p.join('/')));
  const hits = (await fs().searchText(brut, 10).catch(() => [])).filter(x => !noms.has(x.path.join('/'))).slice(0, 6);
  if (t !== token) return;
  docs.innerHTML = hits.length ? '<h4>Dans vos documents</h4>' + hits.map(x => `<button class="row1" data-p="${esc(JSON.stringify(x.path))}">${fileIco({ name: x.path.at(-1)!, dir: false, image: false }, 32)}<span><b>${esc(x.path.at(-1))}</b><small>${esc(x.before)}<mark>${esc(x.hit)}</mark>${esc(x.after)}</small></span></button>`).join('') : '';
}

export function initStartMenu(): void {
  const q = $<HTMLInputElement>('#q');
  q.oninput = () => { $('#all').hidden = true; renderMenu(); };
  q.onkeydown = e => { if (e.key === 'Enter') { const f = $('#mres [data-app],#mres [data-inst],#mres [data-p]'); f && f.click(); } };
  $('#allB').onclick = () => { $('#all').hidden = false; renderMenu(); };
  $('#allX').onclick = () => { $('#all').hidden = true; renderMenu(); };
  $('#menu').addEventListener('click', e => {
    const b = (e.target as Element).closest<HTMLElement>('[data-app],[data-p],[data-inst]'); if (!b) return;
    closePanels();
    if (b.dataset.app) openApp(b.dataset.app, b.dataset.arg);
    else if (b.dataset.inst) {
      const name = b.querySelector('b')?.textContent ?? 'L’appli';
      launchInstalled(+b.dataset.inst).then(() => toast(`${name} démarre…`), err => toast('Lancement impossible', String(err)));
    }
    else openFile(JSON.parse(b.dataset.p!));
  });
  $('#usr').onclick = () => openApp('settings');
  $('#pw').onclick = e => {
    const r = (e.currentTarget as HTMLElement).getBoundingClientRect();
    powerMenu(r.left - 150, r.top - 6);
  };
}
