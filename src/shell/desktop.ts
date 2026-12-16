import { $, $$, esc } from '../core/dom';
import { on } from '../core/bus';
import { node, fsChanged } from '../fs/state';
import { dir, txt, uniq, type DirNode } from '../fs/tree';
import { S, WALLS, saveS } from '../settings/state';
import { apply } from '../settings/apply';
import { ico, getApps, openApp, refreshApp } from '../wm/wm';
import { ask } from '../wm/dialog';
import { openFile } from '../apps/openFile';
import { fileIco } from '../apps/fileIcon';
import { menu } from './contextmenu';
import { toast } from './toast';

/** Raccourcis d'applis posés sur le bureau, avant les fichiers du dossier Bureau. */
const DESK = ['files', 'notes', 'paint', 'term', 'ttt', 'clock', 'about'];

const desktopDir = (): DirNode | null => { const b = node(['Bureau']); return b && b.t === 'dir' ? b : null; };

export function renderDesk(): void {
  const b = desktopDir(), files = b ? Object.keys(b.c) : [], APPS = getApps();
  $('#icons').innerHTML = DESK.map(a => `<button class="di" data-app="${a}">${ico(a, 46)}<span>${APPS[a].n}</span></button>`).join('')
    + files.map(f => `<button class="di" data-f="${esc(f)}">${fileIco(b!.c[f], 46)}<span>${esc(f)}</span></button>`).join('');
}

const openIcon = (d: HTMLElement) => d.dataset.app ? openApp(d.dataset.app) : openFile(['Bureau', d.dataset.f!]);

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
    const d = t.closest<HTMLElement>('.di');
    if (d && d.dataset.f) {
      const f = d.dataset.f, bd = desktopDir()!;
      return menu(e.clientX, e.clientY, [
        ['Ouvrir', () => openIcon(d)],
        ['Renommer', () => ask(document.body, 'Nouveau nom', f, v => { if (v !== f && !bd.c[v]) { bd.c[v] = bd.c[f]; delete bd.c[f]; fsChanged(); } })],
        '-',
        ['Supprimer', () => { delete bd.c[f]; fsChanged(); toast('Supprimé', f); }]
      ]);
    }
    if (d) return menu(e.clientX, e.clientY, [['Ouvrir', () => openIcon(d)]]);
    menu(e.clientX, e.clientY, [
      ['Nouveau dossier', () => { const b = desktopDir()!; b.c[uniq(b, 'Nouveau dossier', '')] = dir(); fsChanged(); }],
      ['Nouveau fichier texte', () => { const b = desktopDir()!; b.c[uniq(b, 'Nouveau document', '.txt')] = txt(''); fsChanged(); }],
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
