import './files.css';
import { $, esc } from '../../core/dom';
import { G, tile } from '../../core/glyphs';
import { fs, freeName, removalKind, sameOrInside, type Entry, type Path, type Place } from '../../fs';
import type { Win } from '../../wm/wm';
import { ask } from '../../wm/dialog';
import { toast } from '../../shell/toast';
import { openFile } from '../openFile';
import { fileIco } from '../fileIcon';
import { confirmRemove, fsFail } from '../remove';

/** Explorateur : dossiers usuels à gauche, fil d'Ariane, grille d'éléments, création/renommage/suppression. */
export function initFiles(w: Win, start?: unknown): void {
  let cur: Path = Array.isArray(start) ? [...start] : [...fs().special.documents], sel: string | null = null, names: string[] = [];
  w.body.innerHTML = `<div class="fx"><aside class="fside"></aside><section class="fmain"><div class="fbar"><button data-a="up" class="ib" title="Dossier parent" aria-label="Dossier parent"><svg viewBox="0 0 24 24"><path d="M12 19V5M6 11l6-6 6 6"/></svg></button><div class="crumb"></div><span class="sp"></span><button data-a="dir">Nouveau dossier</button><button data-a="txt">Nouveau texte</button><button data-a="ren">Renommer</button><button data-a="del">Supprimer</button></div><div class="fgrid" tabindex="0"></div><div class="fstat"></div></section></div>`;
  const B = w.body, side = $('.fside', B), grid = $('.fgrid', B), crumb = $('.crumb', B), stat = $('.fstat', B);
  let places: Place[] = [], token = 0;
  const r = async () => {
    const t = ++token;
    let items: Entry[];
    try { items = await fs().list(cur); }
    catch { cur = [...fs().special.documents]; sel = null; items = await fs().list(cur).catch(() => []); }
    places = await fs().places();
    if (t !== token) return;
    names = items.map(e => e.name);
    if (sel && !names.includes(sel)) sel = null;
    // Dossier usuel le plus précis qui contient le dossier courant.
    const here = places.filter(p => sameOrInside(cur, p.path)).sort((a, b) => b.path.length - a.path.length)[0];
    side.innerHTML = places.map((p, i) => `<button data-k="${i}" class="${p === here ? 'on' : ''}">${tile('#f2b33d', G.dir, 20)}${esc(p.label)}</button>`).join('');
    crumb.innerHTML = cur.map((p, i) => `<button data-i="${i}">${esc(p)}</button>`).join('<span>›</span>');
    items.sort((a, b) => (+b.dir - +a.dir) || a.name.localeCompare(b.name, 'fr'));
    grid.innerHTML = items.length
      ? items.map(e => `<button class="fi ${sel === e.name ? 'on' : ''}" data-n="${esc(e.name)}">${fileIco(e, 48)}<span>${esc(e.name)}</span></button>`).join('')
      : '<p class="empty">Ce dossier est vide.</p>';
    stat.textContent = `${items.length} élément${items.length > 1 ? 's' : ''}${sel ? ' · « ' + sel + ' » sélectionné' : ''}`;
    const del = $<HTMLButtonElement>('[data-a=del]', B);
    del.textContent = sel && removalKind([...cur, sel]) === 'deleted' ? 'Supprimer définitivement' : 'Supprimer';
    $<HTMLButtonElement>('[data-a=ren]', B).disabled = del.disabled = !sel;
    $<HTMLButtonElement>('[data-a=up]', B).disabled = cur.length <= 1 && !(fs().kind === 'tauri' && cur.length === 1);
    w.title((cur.at(-1) ?? here?.label ?? 'Fichiers') + ' – Fichiers');
  };
  w.refresh = () => { r(); };
  const go = (p: Path) => { cur = p; sel = null; r(); };
  side.onclick = e => { const b = (e.target as Element).closest<HTMLElement>('[data-k]'); if (b) go([...places[+b.dataset.k!].path]); };
  crumb.onclick = e => { const b = (e.target as Element).closest<HTMLElement>('[data-i]'); if (b) go(cur.slice(0, +b.dataset.i! + 1)); };
  grid.onclick = e => { const b = (e.target as Element).closest<HTMLElement>('.fi'); sel = b ? b.dataset.n! : null; r(); };
  grid.ondblclick = async e => {
    const b = (e.target as Element).closest<HTMLElement>('.fi'); if (!b) return;
    const p = [...cur, b.dataset.n!], st = await fs().stat(p);
    if (st?.dir) go(p); else openFile(p);
  };
  const del = () => { if (sel) confirmRemove(w.el, [...cur, sel], () => { sel = null; }); };
  const up = () => { if (cur.length > 1 || (fs().kind === 'tauri' && cur.length)) go(cur.slice(0, -1)); };
  w.onkey = e => {
    if (e.key === 'Delete') del();
    if (e.key === 'Backspace') up();
  };
  $('.fbar', B).onclick = async e => {
    const a = (e.target as Element).closest<HTMLElement>('[data-a]')?.dataset.a; if (!a) return;
    const d = [...cur];
    if (a === 'up') up();
    if (a === 'dir') ask(w.el, 'Nom du dossier', await freeName(d, 'Nouveau dossier', ''), async v => {
      try { await fs().mkdir([...d, await freeName(d, v, '')]); } catch (err) { fsFail('Création impossible', err); }
    });
    if (a === 'txt') ask(w.el, 'Nom du fichier', await freeName(d, 'Nouveau document', '.txt'), async v => {
      if (!/\.\w+$/.test(v)) v += '.txt';
      const n = names.includes(v) ? await freeName(d, v.replace(/\.txt$/i, ''), '.txt') : v;
      try { sel = n; await fs().writeText([...d, n], ''); } catch (err) { fsFail('Création impossible', err); }
    });
    if (a === 'ren' && sel) {
      const o = sel;
      ask(w.el, 'Nouveau nom', o, async v => {
        if (v === o) return;
        if (names.includes(v)) return toast('Nom déjà utilisé', v);
        try { sel = v; await fs().rename([...d, o], v); } catch (err) { sel = o; fsFail('Renommage impossible', err); }
      });
    }
    if (a === 'del') del();
  };
  r();
}
