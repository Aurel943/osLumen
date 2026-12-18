import './files.css';
import { $, esc } from '../../core/dom';
import { G, tile } from '../../core/glyphs';
import { fs, freeName, removalKind, sameOrInside, type Entry, type Path, type Place } from '../../fs';
import type { Win } from '../../wm/wm';
import { ask } from '../../wm/dialog';
import { toast } from '../../shell/toast';
import { errText } from '../../system/controls';
import { openFile, openWithSystem, unzipAsk } from '../openFile';
import { menu, type MenuItem } from '../../shell/contextmenu';
import { fileIco } from '../fileIcon';
import { confirmRemove, fsFail } from '../remove';
import { memeNom, nomRefuse } from '../../fs/texte';

/** Nom refusé (/, :, ?…) : l'explique et renvoie true. Les accents et emojis sont acceptés. */
const refuse = (nom: string) => { const r = nomRefuse(nom); if (r) toast('Nom non autorisé', r[0].toUpperCase() + r.slice(1), 'error'); return !!r; };

/** Presse-papiers partagé par toutes les fenêtres Fichiers. */
let clip: { p: Path; cut: boolean } | null = null;
const same = (a: Path, b: Path) => a.length === b.length && a.every((s, i) => s === b[i]);

/** Explorateur : dossiers usuels à gauche, fil d'Ariane, grille, création, renommage, suppression,
 *  couper/copier/coller, glisser-déposer, ouverture avec l'appli de l'ordinateur. */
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
      ? items.map(e => `<button class="fi ${sel === e.name ? 'on' : ''} ${clip?.cut && same(clip.p, [...cur, e.name]) ? 'cut' : ''}" data-n="${esc(e.name)}" data-dir="${e.dir ? 1 : ''}" draggable="true">${fileIco(e, 48)}<span>${esc(e.name)}</span></button>`).join('')
      : '<p class="empty">Ce dossier est vide.</p>';
    status(items.length);
    $<HTMLButtonElement>('[data-a=up]', B).disabled = cur.length <= 1 && !(fs().kind === 'tauri' && cur.length === 1);
    w.title((cur.at(-1) ?? here?.label ?? 'Fichiers') + ' – Fichiers');
  };
  /** Barre d'état et boutons qui dépendent de la sélection. */
  const status = (n: number) => {
    stat.textContent = `${n} élément${n > 1 ? 's' : ''}${sel ? ' · « ' + sel + ' » sélectionné' : ''}${clip ? ` · « ${clip.p.at(-1)} » ${clip.cut ? 'coupé' : 'copié'}` : ''}`;
    const del = $<HTMLButtonElement>('[data-a=del]', B);
    del.textContent = sel && removalKind([...cur, sel]) === 'deleted' ? 'Supprimer définitivement' : 'Supprimer';
    $<HTMLButtonElement>('[data-a=ren]', B).disabled = del.disabled = !sel;
  };
  w.refresh = () => { r(); };
  const go = (p: Path) => { cur = p; sel = null; r(); };
  side.onclick = e => { const b = (e.target as Element).closest<HTMLElement>('[data-k]'); if (b) go([...places[+b.dataset.k!].path]); };
  crumb.onclick = e => { const b = (e.target as Element).closest<HTMLElement>('[data-i]'); if (b) go(cur.slice(0, +b.dataset.i! + 1)); };
  // La sélection change sur place : reconstruire la grille casserait le double-clic.
  grid.onclick = e => {
    const b = (e.target as Element).closest<HTMLElement>('.fi'); sel = b ? b.dataset.n! : null;
    grid.querySelectorAll('.fi').forEach(x => x.classList.toggle('on', x === b));
    status(names.length);
  };
  grid.ondblclick = e => { const b = (e.target as Element).closest<HTMLElement>('.fi'); if (b) open(b.dataset.n!); };
  const del = () => { if (sel) confirmRemove(w.el, [...cur, sel], () => { sel = null; }); };
  const rename = () => {
    if (!sel) return;
    const o = sel, d = [...cur];
    ask(w.el, 'Nouveau nom', o, async v => {
      v = v.normalize('NFC');
      if (v === o.normalize('NFC')) return;
      if (refuse(v)) return;
      if (names.some(n => memeNom(n, v))) return toast('Nom déjà utilisé', v);
      try { sel = v; await fs().rename([...d, o], v); } catch (err) { sel = o; fsFail('Renommage impossible', err); }
    });
  };
  const take = (cut: boolean) => { if (!sel) return; clip = { p: [...cur, sel], cut }; r(); toast(cut ? 'Coupé' : 'Copié', sel + ' · Ctrl + V pour coller', null); };
  /** Déplace (ou copie) src dans le dossier dir. */
  const put = async (src: Path, dir: Path, cut: boolean) => {
    const name = src.at(-1)!;
    if (sameOrInside(dir, src)) return toast('Impossible', 'Un dossier ne peut pas aller dans lui-même.', 'error');
    try {
      if (cut) {
        if (same(src.slice(0, -1), dir)) return;
        await fs().move(src, dir); sel = same(dir, cur) ? name : sel;
      } else sel = same(dir, cur) ? await fs().copy(src, dir) : sel;
    } catch (err) { fsFail(cut ? 'Déplacement impossible' : 'Copie impossible', err); }
  };
  const paste = async () => {
    if (!clip) return;
    const c = clip; if (c.cut) clip = null;
    await put(c.p, [...cur], c.cut); r();
  };
  const open = async (n: string) => { const p = [...cur, n], st = await fs().stat(p); if (st?.dir) go(p); else openFile(p); };
  const up = () => { if (cur.length > 1 || (fs().kind === 'tauri' && cur.length)) go(cur.slice(0, -1)); };
  w.onkey = e => {
    const k = e.key.toLowerCase(), mod = e.ctrlKey || e.metaKey;
    if (e.key === 'Delete') del();
    else if (e.key === 'Backspace') up();
    else if (e.key === 'F2') rename();
    else if (e.key === 'Enter' && sel) open(sel);
    else if (mod && k === 'c') take(false);
    else if (mod && k === 'x') take(true);
    else if (mod && k === 'v') paste();
    else return;
    e.preventDefault();
  };
  const zip = async (p: Path) => {
    toast('Compression en cours…', p.at(-1), null);
    try { const { compressZip } = await import('../../fs/archive'); const n = await compressZip(p); sel = n; r(); toast('Archive créée', n); }
    catch (err) { toast('Compression impossible', errText(err), 'error'); }
  };
  // Menu contextuel : sur un élément, ou dans le vide du dossier.
  grid.oncontextmenu = e => {
    e.preventDefault();
    const b = (e.target as Element).closest<HTMLElement>('.fi');
    sel = b ? b.dataset.n! : null; r();
    const d = [...cur];
    const it: MenuItem[] = b
      ? [['Ouvrir', () => open(sel!)],
        ...(fs().kind === 'tauri' && !b.dataset.dir ? [['Ouvrir avec l’appli de l’ordinateur', () => openWithSystem([...d, b.dataset.n!])] as MenuItem] : []),
        ...(/\.zip$/i.test(b.dataset.n!) ? [['Extraire ici', () => unzipAsk([...d, b.dataset.n!], w.el)] as MenuItem] : []),
        ['Compresser en .zip', () => zip([...d, b.dataset.n!])],
        '-', ['Couper', () => take(true)], ['Copier', () => take(false)], '-', ['Renommer', rename], [removalKind([...d, b.dataset.n!]) === 'deleted' ? 'Supprimer définitivement' : 'Supprimer', del]]
      : [...(clip ? [[`Coller « ${clip.p.at(-1)} »`, paste] as MenuItem, '-' as const] : []), ['Nouveau dossier', () => ($('[data-a=dir]', B) as HTMLElement).click()], ['Nouveau texte', () => ($('[data-a=txt]', B) as HTMLElement).click()]];
    menu(e.clientX, e.clientY, it);
  };
  // Glisser-déposer : un élément sur un dossier de la grille, de la barre latérale ou du fil d'Ariane le déplace (Ctrl : copie).
  let dragged: Path | null = null;
  grid.ondragstart = e => {
    const b = (e.target as Element).closest<HTMLElement>('.fi'); if (!b) return;
    dragged = [...cur, b.dataset.n!];
    e.dataTransfer!.effectAllowed = 'copyMove';
    e.dataTransfer!.setData('text/plain', b.dataset.n!);
  };
  grid.ondragend = () => { dragged = null; B.querySelectorAll('.drop').forEach(x => x.classList.remove('drop')); };
  const target = (e: DragEvent): [HTMLElement, Path] | null => {
    const t = e.target as Element;
    const fi = t.closest<HTMLElement>('.fi[data-dir="1"]');
    if (fi) return [fi, [...cur, fi.dataset.n!]];
    const pl = t.closest<HTMLElement>('.fside [data-k]');
    if (pl) return [pl, [...places[+pl.dataset.k!].path]];
    const cr = t.closest<HTMLElement>('.crumb [data-i]');
    if (cr) return [cr, cur.slice(0, +cr.dataset.i! + 1)];
    return null;
  };
  B.addEventListener('dragover', e => {
    const tg = dragged && target(e);
    B.querySelectorAll('.drop').forEach(x => x !== tg?.[0] && x.classList.remove('drop'));
    if (!tg || same(tg[1], dragged!) || sameOrInside(tg[1], dragged!)) return;
    e.preventDefault(); e.dataTransfer!.dropEffect = e.ctrlKey ? 'copy' : 'move'; tg[0].classList.add('drop');
  });
  B.addEventListener('drop', async e => {
    const tg = dragged && target(e); if (!tg) return;
    e.preventDefault();
    const src = dragged!; dragged = null; tg[0].classList.remove('drop');
    await put(src, tg[1], !e.ctrlKey); r();
  });
  $('.fbar', B).onclick = async e => {
    const a = (e.target as Element).closest<HTMLElement>('[data-a]')?.dataset.a; if (!a) return;
    const d = [...cur];
    if (a === 'up') up();
    if (a === 'dir') ask(w.el, 'Nom du dossier', await freeName(d, 'Nouveau dossier', ''), async v => {
      v = v.normalize('NFC');
      if (refuse(v)) return;
      try { await fs().mkdir([...d, await freeName(d, v, '')]); } catch (err) { fsFail('Création impossible', err); }
    });
    if (a === 'txt') ask(w.el, 'Nom du fichier', await freeName(d, 'Nouveau document', '.txt'), async v => {
      v = v.normalize('NFC');
      if (!/\.[\p{L}\p{N}]+$/u.test(v)) v += '.txt';
      if (refuse(v)) return;
      const n = names.some(x => memeNom(x, v)) ? await freeName(d, v.replace(/\.txt$/i, ''), '.txt') : v;
      try { sel = n; await fs().writeText([...d, n], ''); } catch (err) { fsFail('Création impossible', err); }
    });
    if (a === 'ren') rename();
    if (a === 'del') del();
  };
  r();
}
