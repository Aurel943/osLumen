import { $, $$, esc } from '../core/dom';
import { on } from '../core/bus';
import { fs, freeName, type Entry } from '../fs';
import { S, WALLS, saveS } from '../settings/state';
import { apply } from '../settings/apply';
import { ico, getApps, openApp, refreshApp } from '../wm/wm';
import { ask } from '../wm/dialog';
import { openFile } from '../apps/openFile';
import { fileIco } from '../apps/fileIcon';
import { confirmRemove, fsFail } from '../apps/remove';
import { undo, undoLabel, undoRename } from '../apps/undo';
import { menu, type MenuItem } from './contextmenu';
import { G, tile } from '../core/glyphs';
import { errText, installSystem, isLive } from '../system/controls';
import { toast } from './toast';

/** Raccourcis d'applis posés sur le bureau, avant les fichiers du dossier Bureau. */
const DESK = ['files', 'notes', 'paint', 'term', 'ttt', 'clock', 'about'];

let token = 0;
/** Mode essai (image ISO) : connu une fois pour toutes au premier affichage. */
let live: Promise<boolean> | null = null;
export async function renderDesk(): Promise<void> {
  const t = ++token, d = fs().special.desktop;
  live ??= isLive();
  const [files, isLiveNow]: [Entry[], boolean] = await Promise.all([fs().list(d).catch(() => []), live]);
  if (t !== token) return;
  const APPS = getApps();
  $('#icons').innerHTML = (isLiveNow ? `<button class="di" data-install>${tile('#ff7a59', G.inst, 46)}<span>Installer Lumen OS</span></button>` : '')
    + DESK.map(a => `<button class="di" data-app="${a}">${ico(a, 46)}<span>${APPS[a].n}</span></button>`).join('')
    + files.map(f => `<button class="di" data-f="${esc(f.name)}">${fileIco(f, 46)}<span>${esc(f.name)}</span></button>`).join('');
}

const install = () => installSystem().then(() => toast('Installateur de Lumen OS', 'Il s’ouvre dans quelques secondes.', null), e => toast('Installation impossible', errText(e), 'error'));
const openIcon = (d: HTMLElement) => 'install' in d.dataset ? install() : d.dataset.app ? openApp(d.dataset.app) : openFile([...fs().special.desktop, d.dataset.f!]);

export function initDesktop(): void {
  const icons = $('#icons');
  icons.addEventListener('click', e => {
    const d = (e.target as Element).closest('.di'); if (!d) return;
    $$('.di.on').forEach(x => x.classList.remove('on')); d.classList.add('on');
  });
  icons.addEventListener('dblclick', e => { const d = (e.target as Element).closest<HTMLElement>('.di'); if (d) openIcon(d); });
  icons.addEventListener('keydown', e => { const d = (e.target as Element).closest<HTMLElement>('.di'); if (d && e.key === 'Enter') { e.preventDefault(); openIcon(d); } });
  $('#desk').addEventListener('contextmenu', e => {
    const t = e.target as Element;
    if (t.closest('.win')) return;
    e.preventDefault();
    const d = t.closest<HTMLElement>('.di'), desk = fs().special.desktop;
    if (d && d.dataset.f) {
      const f = d.dataset.f, p = [...desk, f];
      return menu(e.clientX, e.clientY, [
        ['Ouvrir', () => openIcon(d)],
        ['Renommer', () => ask(document.body, 'Nouveau nom', f, v => { if (v !== f) fs().rename(p, v).then(() => undoRename(p, v), err => fsFail('Renommage impossible', err)); })],
        '-',
        ['Supprimer', () => confirmRemove(document.body, p)]
      ]);
    }
    if (d) return menu(e.clientX, e.clientY, [['Ouvrir', () => openIcon(d)]]);
    menu(e.clientX, e.clientY, [
      ['Nouveau dossier', async () => { try { await fs().mkdir([...desk, await freeName(desk, 'Nouveau dossier', '')]); } catch (err) { fsFail('Création impossible', err); } }],
      ['Nouveau fichier texte', async () => { try { await fs().writeText([...desk, await freeName(desk, 'Nouveau document', '.txt')], ''); } catch (err) { fsFail('Création impossible', err); } }],
      ...(undoLabel() ? [[`Annuler : ${undoLabel()}`, () => void undo()] as MenuItem] : []),
      '-',
      ['Fond d’écran suivant', () => { S.wall = (S.wall + 1) % WALLS.length; saveS(); apply(); refreshApp('settings'); }],
      ['Personnaliser', () => openApp('settings')],
      ['Ouvrir le terminal', () => openApp('term')],
      '-',
      ['Actualiser', () => { renderDesk(); toast('Bureau actualisé'); }]
    ]);
  });
  on('fs:changed', renderDesk);
}
