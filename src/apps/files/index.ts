import './files.css';
import { $, esc } from '../../core/dom';
import { G, tile } from '../../core/glyphs';
import { fsRoot, node, fsChanged } from '../../fs/state';
import { dir, txt, uniq, type DirNode, type Path } from '../../fs/tree';
import type { Win } from '../../wm/wm';
import { ask } from '../../wm/dialog';
import { toast } from '../../shell/toast';
import { openFile } from '../openFile';
import { fileIco } from '../fileIcon';

/** Explorateur : dossiers racine à gauche, fil d'Ariane, grille d'éléments, création/renommage/suppression. */
export function initFiles(w: Win, start?: unknown): void {
  let cur: Path = Array.isArray(start) ? [...start] : ['Documents'], sel: string | null = null;
  w.body.innerHTML = `<div class="fx"><aside class="fside"></aside><section class="fmain"><div class="fbar"><button data-a="up" class="ib" title="Dossier parent" aria-label="Dossier parent"><svg viewBox="0 0 24 24"><path d="M12 19V5M6 11l6-6 6 6"/></svg></button><div class="crumb"></div><span class="sp"></span><button data-a="dir">Nouveau dossier</button><button data-a="txt">Nouveau texte</button><button data-a="ren">Renommer</button><button data-a="del">Supprimer</button></div><div class="fgrid" tabindex="0"></div><div class="fstat"></div></section></div>`;
  const B = w.body, side = $('.fside', B), grid = $('.fgrid', B), crumb = $('.crumb', B), stat = $('.fstat', B);
  const curDir = (): DirNode => node(cur) as DirNode;
  const r = () => {
    let d = node(cur);
    if (!d || d.t !== 'dir') { cur = ['Documents']; d = node(cur) || fsRoot(); sel = null; }
    const D = d as DirNode;
    if (sel && !D.c[sel]) sel = null;
    side.innerHTML = Object.keys(fsRoot().c).map(k => `<button data-k="${esc(k)}" class="${cur[0] === k ? 'on' : ''}">${tile('#f2b33d', G.dir, 20)}${esc(k)}</button>`).join('');
    crumb.innerHTML = cur.map((p, i) => `<button data-i="${i}">${esc(p)}</button>`).join('<span>›</span>');
    const names = Object.keys(D.c).sort((a, b) => (+(D.c[b].t === 'dir') - +(D.c[a].t === 'dir')) || a.localeCompare(b, 'fr'));
    grid.innerHTML = names.length
      ? names.map(n => `<button class="fi ${sel === n ? 'on' : ''}" data-n="${esc(n)}">${fileIco(D.c[n], 48)}<span>${esc(n)}</span></button>`).join('')
      : '<p class="empty">Ce dossier est vide.</p>';
    stat.textContent = `${names.length} élément${names.length > 1 ? 's' : ''}${sel ? ' · « ' + sel + ' » sélectionné' : ''}`;
    $<HTMLButtonElement>('[data-a=ren]', B).disabled = $<HTMLButtonElement>('[data-a=del]', B).disabled = !sel;
    $<HTMLButtonElement>('[data-a=up]', B).disabled = cur.length <= 1;
    w.title(cur.at(-1) + ' – Fichiers');
  };
  w.refresh = r;
  side.onclick = e => { const b = (e.target as Element).closest<HTMLElement>('[data-k]'); if (b) { cur = [b.dataset.k!]; sel = null; r(); } };
  crumb.onclick = e => { const b = (e.target as Element).closest<HTMLElement>('[data-i]'); if (b) { cur = cur.slice(0, +b.dataset.i! + 1); sel = null; r(); } };
  grid.onclick = e => { const b = (e.target as Element).closest<HTMLElement>('.fi'); sel = b ? b.dataset.n! : null; r(); };
  grid.ondblclick = e => {
    const b = (e.target as Element).closest<HTMLElement>('.fi'); if (!b) return;
    const n = b.dataset.n!, d = curDir();
    if (d.c[n].t === 'dir') { cur = [...cur, n]; sel = null; r(); } else openFile([...cur, n]);
  };
  const del = () => {
    if (!sel) return;
    const n = sel;
    ask(w.el, `Supprimer « ${n} » ?`, null, () => { delete curDir().c[n]; sel = null; fsChanged(); toast('Supprimé', n); });
  };
  w.onkey = e => {
    if (e.key === 'Delete') del();
    if (e.key === 'Backspace' && cur.length > 1) { cur.pop(); sel = null; r(); }
  };
  $('.fbar', B).onclick = e => {
    const a = (e.target as Element).closest<HTMLElement>('[data-a]')?.dataset.a; if (!a) return;
    const d = curDir();
    if (a === 'up' && cur.length > 1) { cur.pop(); sel = null; r(); }
    if (a === 'dir') ask(w.el, 'Nom du dossier', uniq(d, 'Nouveau dossier', ''), v => { d.c[uniq(d, v, '')] = dir(); fsChanged(); });
    if (a === 'txt') ask(w.el, 'Nom du fichier', uniq(d, 'Nouveau document', '.txt'), v => {
      if (!/\.\w+$/.test(v)) v += '.txt';
      const n = d.c[v] ? uniq(d, v.replace(/\.txt$/i, ''), '.txt') : v;
      d.c[n] = txt(''); sel = n; fsChanged();
    });
    if (a === 'ren' && sel) {
      const o = sel;
      ask(w.el, 'Nouveau nom', o, v => {
        if (v === o) return;
        if (d.c[v]) return toast('Nom déjà utilisé', v);
        d.c[v] = d.c[o]; delete d.c[o]; sel = v; fsChanged();
      });
    }
    if (a === 'del') del();
  };
  r();
}
