import './files.css';
import { $, $$, esc } from '../../core/dom';
import { store } from '../../core/store';
import { G, tile } from '../../core/glyphs';
import { fs, freeName, onDisk, removalKind, sameOrInside, segLabel, showPath, type Detail, type Entry, type Path, type Place } from '../../fs';
import { openApp, type Win } from '../../wm/wm';
import { canScan, startScan } from '../../system/security';
import { ask } from '../../wm/dialog';
import { toast } from '../../shell/toast';
import { errText } from '../../system/controls';
import { bytes } from '../../system/info';
import { inTauri } from '../../core/env';
import { DRIVES, connectShare, disconnectShare, ejectDrive, openDrive, shareAddress } from '../../system/drives';
import { openFile, openInLumen, openWithSystem, unzipAsk } from '../openFile';
import { choisirAppli } from '../ouvrirAvec';
import { extHere } from '../../system/extwin';
import { menu, type MenuItem } from '../../shell/contextmenu';
import { fileIco } from '../fileIcon';
import { confirmRemove, fsFail } from '../remove';
import { undo, undoCreate, undoLabel, undoMove, undoRename } from '../undo';
import { memeNom, nomRefuse } from '../../fs/texte';
import { thumbKey, thumbOf, watchThumbs } from './vignettes';
import { kindOf, sortItems, type Item, type SortKey } from './sort';

/** Nom refusé (/, :, ?…) : l'explique et renvoie true. Les accents et emojis sont acceptés. */
const refuse = (nom: string) => { const r = nomRefuse(nom); if (r) toast('Nom non autorisé', r[0].toUpperCase() + r.slice(1), 'error'); return !!r; };

/** Presse-papiers partagé par toutes les fenêtres Fichiers. */
let clip: { items: Path[]; cut: boolean } | null = null;
const same = (a: Path, b: Path) => a.length === b.length && a.every((s, i) => s === b[i]);
const many = (n: number) => `${n} élément${n > 1 ? 's' : ''}`;
const when = (t: number) => (t ? new Date(t).toLocaleString('fr-FR', { dateStyle: 'short', timeStyle: 'short' }) : '—');

/** Affichage choisi, commun à toutes les fenêtres et gardé d'une session à l'autre. */
interface View { list: boolean; sort: SortKey; desc: boolean }
let view: View | null = null;
const V = (): View => (view ??= { list: false, sort: 'name', desc: false, ...store.get<Partial<View>>('files', {}) });
const SORTS: [SortKey, string][] = [['name', 'Nom'], ['mtime', 'Modifié le'], ['kind', 'Type'], ['size', 'Taille']];
/** Résultats de recherche montrés au plus. */
const FOUND = 200;

/** Explorateur : dossiers usuels et disques externes à gauche, fil d'Ariane, grille ou liste triable, sélection multiple,
 *  recherche dans le dossier, couper/copier/coller, glisser-déposer, annulation. */
export function initFiles(w: Win, start?: unknown): void {
  let cur: Path = Array.isArray(start) ? [...start] : [...fs().special.documents];
  /** Éléments montrés ; la clé est le chemin depuis `cur` (« a.txt », ou « Sous/a.txt » pour un résultat de recherche). */
  let items: Item[] = [], query = '', anchor: string | null = null;
  const sel = new Set<string>();
  w.body.innerHTML = `<div class="fx"><aside class="fside"></aside><section class="fmain">
<div class="fbar fnav"><button data-a="up" class="ib" title="Dossier parent" aria-label="Dossier parent"><svg viewBox="0 0 24 24"><path d="M12 19V5M6 11l6-6 6 6"/></svg></button><button data-a="undo" class="ib" aria-label="Annuler"><svg viewBox="0 0 24 24"><path d="M8 5 4 9l4 4M4 9h10a5.5 5.5 0 0 1 0 11H9"/></svg></button><div class="crumb"></div><span class="sp"></span><input type="search" class="fq" placeholder="Rechercher ici" aria-label="Rechercher dans ce dossier" autocomplete="off"><button data-a="sort" class="ib" title="Trier" aria-label="Trier"><svg viewBox="0 0 24 24"><path d="M7 5v14M4 16l3 3 3-3M13 7h7M13 12h5M13 17h3"/></svg></button><button data-a="view" class="ib"></button></div>
<div class="fbar"><button data-a="dir">Nouveau dossier</button><button data-a="txt">Nouveau texte</button><button data-a="ren">Renommer</button><button data-a="del">Supprimer</button></div><div class="fgrid" tabindex="0"></div><div class="fstat"></div></section></div>`;
  const B = w.body, side = $('.fside', B), grid = $('.fgrid', B), crumb = $('.crumb', B), stat = $('.fstat', B), q = $<HTMLInputElement>('.fq', B);
  const btn = (a: string) => $<HTMLButtonElement>(`[data-a=${a}]`, B);
  const path = (k: string): Path => [...cur, ...k.split('/')];
  const picked = (): Path[] => items.filter(i => sel.has(i.key)).map(i => path(i.key));
  let places: Place[] = [], token = 0;

  /** Dossier courant, avec tailles et dates. */
  const read = async (): Promise<Item[]> => {
    const [l, d] = await Promise.all([fs().list(cur), fs().details(cur).catch(() => ({} as Record<string, Detail>))]);
    return l.map(e => ({ key: e.name, e, size: d[e.name]?.size ?? 0, mtime: d[e.name]?.mtime ?? 0, where: '' }));
  };
  /** Éléments du dossier et de ses sous-dossiers dont le nom contient la recherche. */
  const find = async (): Promise<Item[]> => {
    const found = await fs().search(query, FOUND, cur), dirs = new Map<string, Promise<[Entry[], Record<string, Detail>]>>();
    return (await Promise.all(found.map(async p => {
      const d = p.slice(0, -1), k = d.join('/');
      if (!dirs.has(k)) dirs.set(k, Promise.all([fs().list(d).catch(() => []), fs().details(d).catch(() => ({}))]));
      const [l, det] = await dirs.get(k)!, n = p.at(-1)!, e = l.find(x => x.name === n);
      return e ? [{ key: p.slice(cur.length).join('/'), e, size: det[n]?.size ?? 0, mtime: det[n]?.mtime ?? 0, where: showPath(d.slice(cur.length)) }] : [];
    }))).flat();
  };
  const r = async () => {
    const t = ++token;
    let v: Item[];
    try { v = await (query ? find() : read()); }
    catch { if (t !== token) return; cur = [...fs().special.documents]; sel.clear(); v = await read().catch(() => []); }
    const pl = await fs().places();
    if (t !== token) return;
    places = pl; items = sortItems(v, V().sort, V().desc);
    for (const k of [...sel]) if (!items.some(i => i.key === k)) sel.delete(k);
    // Dossier usuel le plus précis qui contient le dossier courant.
    const here = places.filter(p => sameOrInside(cur, p.path) && (onDisk(cur) === !!p.disk)).sort((a, b) => b.path.length - a.path.length)[0];
    const row = (p: Place, i: number, label = p.label, net = false) => `<button data-k="${i}" class="${p === here ? 'on' : ''}">${p.disk ? tile(net ? '#3d8f9e' : '#4f8f6b', net ? G.net : G.usb, 20) : tile('#f2b33d', G.dir, 20)}<span>${esc(label)}</span></button>`;
    /** Disque ou partage : son dossier s'il est ouvert, sinon de quoi l'ouvrir ; et un bouton pour l'éjecter ou le fermer. */
    const drive = (d: (typeof DRIVES)[number], i: number) => {
      const k = places.findIndex(p => p.path[0] === d.seg), out = d.net ? 'Fermer' : 'Éjecter';
      const tip = d.net ? (d.mount ? 'Dossier partagé du réseau' : 'Fermé : cliquez pour vous connecter') : d.encrypted ? 'Disque chiffré : il ne peut pas être ouvert ici' : `${bytes(d.size)}${d.free === null ? '' : ` · ${bytes(d.free)} libres`}`;
      return `<div class="drv" title="${esc(tip)}">${d.seg && k >= 0 ? row(places[k], k, d.name, d.net) : `<button data-m="${i}"${d.usable ? '' : ' disabled'}>${tile('#8796a8', d.net ? G.net : G.usb, 20)}<span>${esc(d.name)}</span></button>`}${d.mount ? `<button class="ej" data-e="${i}" title="${out}" aria-label="${out} ${esc(d.name)}"><svg viewBox="0 0 24 24"><path d="M12 5l7 9H5zM5 18.5h14"/></svg></button>` : ''}</div>`;
    };
    const disks = DRIVES.map((d, i) => (d.net ? '' : drive(d, i))).join(''), nets = DRIVES.map((d, i) => (d.net ? drive(d, i) : '')).join('');
    side.innerHTML = places.map((p, i) => (p.disk ? '' : row(p, i))).join('') + (disks && `<h4>Disques externes</h4>${disks}`)
      + (inTauri() ? `<h4>Réseau</h4>${nets}<button data-net>${tile('#3d8f9e', G.net, 20)}<span>Partages réseau…</span></button>` : '');
    crumb.innerHTML = cur.map((p, i) => `<button data-i="${i}">${esc(segLabel(p))}</button>`).join('<span>›</span>');
    paint();
    btn('up').disabled = cur.length <= 1 && !(fs().kind === 'tauri' && cur.length === 1);
    w.title((cur.length ? segLabel(cur.at(-1)!) : here?.label ?? 'Fichiers') + ' – Fichiers');
  };
  /** Aperçus : l'icône d'une image devient l'image elle-même. */
  const key = (i: Item) => thumbKey(path(i.key), i.mtime, i.size);
  const thumb = (url: string) => `<img class="fth" src="${url}" alt="" draggable="false">`;
  const pic = (i: Item, s: number) => { const u = i.e.image ? thumbOf(key(i)) : ''; return u ? thumb(u) : fileIco(i.e, s); };
  const thumbs = watchThumbs(grid, el => { const i = items.find(x => x.key === el.dataset.n); return i ? { path: path(i.key), key: key(i), size: i.size } : null; },
    (el, url) => { const ico = (el.querySelector('.nm') ?? el).firstElementChild; if (ico) ico.outerHTML = thumb(url); });
  /** Grille ou liste. */
  const paint = () => {
    // Des résultats de recherche ont besoin de leur dossier : toujours en liste.
    const list = V().list || !!query, top = grid.scrollTop;
    const cutKeys = clip?.cut ? new Set(clip.items.map(p => p.join('/'))) : null;
    grid.classList.toggle('list', list);
    grid.classList.toggle('found', !!query);
    grid.innerHTML = (list && items.length ? `<div class="fhead">${SORTS.map(([k, n]) => `<button data-s="${k}"${V().sort === k ? ` aria-pressed="true"` : ''}>${n}${V().sort === k ? (V().desc ? ' ↓' : ' ↑') : ''}</button>`).join('')}</div>` : '')
      + (items.map(i => {
        const c = `fi${sel.has(i.key) ? ' on' : ''}${cutKeys?.has(path(i.key).join('/')) ? ' cut' : ''}`, at = `class="${c}" data-n="${esc(i.key)}" data-dir="${i.e.dir ? 1 : ''}"${i.e.image ? ' data-img' : ''} aria-pressed="${sel.has(i.key)}" draggable="true"`;
        return list
          ? `<button ${at}><span class="nm">${pic(i, 22)}<span>${esc(i.e.name)}${i.where ? `<small>${esc(i.where)}</small>` : ''}</span></span><span>${when(i.mtime)}</span><span>${kindOf(i.e)}</span><span class="sz">${i.e.dir ? '' : bytes(i.size)}</span></button>`
          : `<button ${at}>${pic(i, 48)}<span>${esc(i.e.name)}</span></button>`;
      }).join('') || `<p class="empty">${query ? 'Aucun résultat dans ce dossier.' : 'Ce dossier est vide.'}</p>`);
    grid.scrollTop = top;
    thumbs.scan();
    const v = btn('view');
    v.title = V().list ? 'Afficher en icônes' : 'Afficher en liste'; v.setAttribute('aria-label', v.title);
    v.innerHTML = V().list ? '<svg viewBox="0 0 24 24"><path d="M5 5h5v5H5zM14 5h5v5h-5zM5 14h5v5H5zM14 14h5v5h-5z"/></svg>' : '<svg viewBox="0 0 24 24"><path d="M4 6h16M4 12h16M4 18h16"/></svg>';
    status();
  };
  /** Barre d'état et boutons qui dépendent de la sélection. */
  const status = () => {
    const s = items.filter(i => sel.has(i.key)), size = s.reduce((a, i) => a + i.size, 0);
    const picks = !s.length ? '' : s.length === 1 ? ` · « ${s[0].e.name} » sélectionné${s[0].e.dir ? '' : ` (${bytes(size)})`}` : ` · ${s.length} sélectionnés${size ? ` (${bytes(size)})` : ''}`;
    stat.textContent = `${query && items.length >= FOUND ? `${FOUND} premiers résultats` : many(items.length)}${picks}${clip ? ` · ${clip.items.length === 1 ? `« ${clip.items[0].at(-1)} » ${clip.cut ? 'coupé' : 'copié'}` : `${many(clip.items.length)} ${clip.cut ? 'coupés' : 'copiés'}`}` : ''}`;
    btn('del').textContent = s.length && removalKind(path(s[0].key)) === 'deleted' ? 'Supprimer définitivement' : 'Supprimer';
    btn('ren').disabled = sel.size !== 1; btn('del').disabled = !sel.size;
    const u = undoLabel(), b = btn('undo');
    b.disabled = !u; b.title = u ? `Annuler : ${u} (Ctrl + Z)` : 'Rien à annuler';
  };
  /** La sélection change sur place : reconstruire la grille casserait le double-clic. */
  const mark = () => {
    $$('.fi', grid).forEach(x => { const s = sel.has(x.dataset.n!); x.classList.toggle('on', s); x.setAttribute('aria-pressed', String(s)); });
    status();
  };
  const range = (a: string, b: string) => {
    const i = items.findIndex(x => x.key === a), j = items.findIndex(x => x.key === b);
    if (i >= 0 && j >= 0) items.slice(Math.min(i, j), Math.max(i, j) + 1).forEach(x => sel.add(x.key));
  };
  const pick = (k: string | null, e: { ctrlKey: boolean; metaKey: boolean; shiftKey: boolean }) => {
    const add = e.ctrlKey || e.metaKey;
    if (e.shiftKey && k && anchor) { if (!add) sel.clear(); range(anchor, k); return mark(); }
    if (add && k) { if (!sel.delete(k)) sel.add(k); }
    else if (!add) { sel.clear(); if (k) sel.add(k); }
    if (k) anchor = k;
    mark();
  };
  w.refresh = () => { r(); };
  const go = (p: Path) => { cur = p; sel.clear(); anchor = null; query = q.value = ''; grid.scrollTop = 0; r(); };
  side.onclick = e => {
    const b = (e.target as Element).closest<HTMLElement>('button'); if (!b) return;
    if (b.dataset.k) go([...places[+b.dataset.k].path]);
    else if ('net' in b.dataset) openApp('network');
    else if (b.dataset.m && DRIVES[+b.dataset.m].net) {
      const d = DRIVES[+b.dataset.m];
      (b as HTMLButtonElement).disabled = true;
      // Mot de passe inconnu ou refusé : la fenêtre des partages le demande.
      connectShare(shareAddress(d), d.user).then(o => { if (o.drive?.seg) go([o.drive.seg]); }, x => {
        (b as HTMLButtonElement).disabled = false;
        if (/besoin|refus/.test(errText(x))) openApp('network', d.id); else toast('Partage indisponible', errText(x), 'error');
      });
    }
    else if (b.dataset.m) openDrive(DRIVES[+b.dataset.m]).then(s => go([s]), x => toast('Ouverture impossible', errText(x), 'error'));
    else if (b.dataset.e) {
      const d = DRIVES[+b.dataset.e];
      // Le dossier affiché ne doit pas retenir le disque.
      if (cur[0] === d.seg) go([...fs().special.documents]);
      if (d.net) disconnectShare(d, false).catch(x => toast('Fermeture impossible', errText(x), 'error')); else void ejectDrive(d);
    }
  };
  crumb.onclick = e => { const b = (e.target as Element).closest<HTMLElement>('[data-i]'); if (b) go(cur.slice(0, +b.dataset.i! + 1)); };
  const setView = (v: Partial<View>) => { Object.assign(V(), v); store.set('files', V()); items = sortItems(items, V().sort, V().desc); paint(); };
  grid.onclick = e => {
    const s = (e.target as Element).closest<HTMLElement>('[data-s]');
    if (s) { const k = s.dataset.s as SortKey; return setView({ sort: k, desc: V().sort === k && !V().desc }); }
    pick((e.target as Element).closest<HTMLElement>('.fi')?.dataset.n ?? null, e);
  };
  grid.ondblclick = e => { const b = (e.target as Element).closest<HTMLElement>('.fi'); if (b) open(b.dataset.n!); };
  let timer: ReturnType<typeof setTimeout> | undefined;
  q.oninput = () => { clearTimeout(timer); timer = setTimeout(() => { query = q.value.trim(); sel.clear(); r(); }, 250); };
  q.onkeydown = e => {
    if (e.key === 'Escape' && q.value) { e.stopPropagation(); q.value = query = ''; r(); }
    if (e.key === 'ArrowDown' || e.key === 'Enter') { e.preventDefault(); $<HTMLElement>('.fi', grid)?.focus(); }
    // Les touches de la saisie ne pilotent pas la liste (Suppr, Ctrl + V…).
    if (e.key !== 'Escape' && !e.altKey) e.stopPropagation();
  };

  const del = () => { const l = picked(); if (l.length) confirmRemove(w.el, l, () => sel.clear()); };
  const rename = () => {
    if (sel.size !== 1) return;
    const k = [...sel][0], p = path(k), o = p.at(-1)!;
    ask(w.el, 'Nouveau nom', o, async v => {
      v = v.normalize('NFC');
      if (v === o.normalize('NFC')) return;
      if (refuse(v)) return;
      const names = await fs().list(p.slice(0, -1)).then(l => l.map(e => e.name), () => [] as string[]);
      if (names.some(n => n !== o && memeNom(n, v))) return toast('Nom déjà utilisé', v);
      const nk = [...k.split('/').slice(0, -1), v].join('/');
      try { sel.clear(); sel.add(nk); await fs().rename(p, v); undoRename(p, v); r(); } catch (err) { sel.clear(); sel.add(k); fsFail('Renommage impossible', err); r(); }
    });
  };
  const take = (cut: boolean) => {
    const l = picked(); if (!l.length) return;
    clip = { items: l, cut }; paint();
    toast(cut ? 'Coupé' : 'Copié', (l.length === 1 ? l[0].at(-1) : many(l.length)) + ' · Ctrl + V pour coller', null);
  };
  /** Déplace (ou copie) les éléments dans le dossier dir. */
  const put = async (src: Path[], dir: Path, cut: boolean) => {
    if (src.some(p => sameOrInside(dir, p))) return toast('Impossible', 'Un dossier ne peut pas aller dans lui-même.', 'error');
    const todo = cut ? src.filter(p => !same(p.slice(0, -1), dir)) : src, ok: Path[] = [], made: Path[] = [], ko: string[] = [];
    if (!todo.length) return;
    const slow = setTimeout(() => toast(cut ? 'Déplacement en cours…' : 'Copie en cours…', many(todo.length), null), 1200);
    for (const p of todo) {
      try {
        if (cut) { await fs().move(p, dir); ok.push(p); made.push([...dir, p.at(-1)!]); }
        else made.push([...dir, await fs().copy(p, dir)]);
      } catch (e) { ko.push(`${p.at(-1)} : ${(e as Error).message}`); }
    }
    clearTimeout(slow);
    if (ko.length) toast(cut ? 'Déplacement impossible' : 'Copie impossible', ko.slice(0, 3).join(' · ') + (ko.length > 3 ? '…' : ''), 'error');
    if (made.length) {
      if (cut) undoMove(ok, dir); else undoCreate(made, 'copie');
      if (same(dir, cur)) { sel.clear(); made.forEach(p => sel.add(p.at(-1)!)); }
    }
  };
  const paste = async () => {
    if (!clip) return;
    const c = clip; if (c.cut) clip = null;
    await put(c.items, [...cur], c.cut); r();
  };
  const open = async (k: string) => { const p = path(k), st = await fs().stat(p); if (st?.dir) go(p); else openFile(p); };
  const up = () => { if (cur.length > 1 || (fs().kind === 'tauri' && cur.length)) go(cur.slice(0, -1)); };
  /** Flèches : élément voisin, d'après la position à l'écran. */
  const step = (key: string, e: KeyboardEvent) => {
    const all = $$('.fi', grid); if (!all.length) return;
    const at = all.findIndex(x => x === document.activeElement || x.dataset.n === anchor), cols = Math.max(1, all.filter(x => x.offsetTop === all[0].offsetTop).length);
    const d = { ArrowLeft: -1, ArrowRight: 1, ArrowUp: -cols, ArrowDown: cols }[key]!, i = at < 0 ? 0 : Math.max(0, Math.min(all.length - 1, at + d)), n = all[i];
    n.focus(); n.scrollIntoView({ block: 'nearest' });
    if (e.shiftKey) { const a = anchor ?? n.dataset.n!; sel.clear(); range(a, n.dataset.n!); mark(); n.focus(); return; }
    pick(n.dataset.n!, { ctrlKey: false, metaKey: false, shiftKey: false });
  };
  w.onkey = e => {
    if ($('.dlg', w.el)) return;
    const k = e.key.toLowerCase(), mod = e.ctrlKey || e.metaKey;
    if (e.key === 'Delete') del();
    else if (e.key === 'Backspace') up();
    else if (e.key === 'F2') rename();
    else if (e.key === 'Enter' && sel.size === 1 && !(e.target as Element).closest?.('.fbar,.fside,.fhead')) open([...sel][0]);
    else if (/^Arrow/.test(e.key) && !mod && !e.altKey) step(e.key, e);
    else if (e.key === 'Escape' && sel.size) { sel.clear(); mark(); }
    else if (mod && k === 'a') { items.forEach(i => sel.add(i.key)); mark(); }
    else if (mod && k === 'c') take(false);
    else if (mod && k === 'x') take(true);
    else if (mod && k === 'v') paste();
    else if (mod && k === 'z') void undo();
    else if (mod && k === 'f') q.focus();
    else return;
    e.preventDefault();
  };
  const zip = async (p: Path) => {
    toast('Compression en cours…', p.at(-1), null);
    try { const { compressZip } = await import('../../fs/archive'); const n = await compressZip(p); sel.clear(); sel.add(n); r(); toast('Archive créée', n); }
    catch (err) { toast('Compression impossible', errText(err), 'error'); }
  };
  const sorts = (): MenuItem[] => [...SORTS.map(([k, n]): MenuItem => [`${V().sort === k ? '✓ ' : ''}${n}`, () => setView({ sort: k })]), '-', [V().desc ? 'Ordre croissant' : 'Ordre décroissant', () => setView({ desc: !V().desc })]];
  // Menu contextuel : sur un élément (ou toute la sélection), ou dans le vide du dossier.
  grid.oncontextmenu = e => {
    e.preventDefault();
    const k = (e.target as Element).closest<HTMLElement>('.fi')?.dataset.n;
    if (!k || !sel.has(k)) pick(k ?? null, { ctrlKey: false, metaKey: false, shiftKey: false });
    const p = k ? path(k) : cur, one = sel.size === 1, session = extHere(), isDir = !!k && !!items.find(i => i.key === k)?.e.dir, u = undoLabel();
    const it: MenuItem[] = k
      ? [...(one ? [['Ouvrir', () => open(k)],
        ...(query ? [['Ouvrir l’emplacement', () => { const d = p.slice(0, -1); go(d); sel.add(p.at(-1)!); }]] : []),
        ...(fs().kind === 'tauri' && !isDir ? [session ? ['Ouvrir avec…', () => void choisirAppli(w.el, p, !!items.find(i => i.key === k)?.e.image, openInLumen)] : ['Ouvrir avec l’appli de l’ordinateur', () => openWithSystem(p)]] : []),
        ...(/\.zip$/i.test(k) ? [['Extraire ici', () => unzipAsk(p, w.el)]] : []),
        ['Compresser en .zip', () => zip(p)], ...(canScan() ? [['Rechercher des virus', () => { openApp('security'); void startScan('choix', p.join('/')); }]] : []), '-'] as MenuItem[] : []),
        ['Couper', () => take(true)], ['Copier', () => take(false)], '-', ...(one ? [['Renommer', rename] as MenuItem] : []), [removalKind(p) === 'deleted' ? 'Supprimer définitivement' : 'Supprimer', del]]
      : [...(clip ? [[`Coller ${clip.items.length === 1 ? `« ${clip.items[0].at(-1)} »` : many(clip.items.length)}`, paste] as MenuItem, '-' as const] : []),
        ...(u ? [[`Annuler : ${u}`, () => void undo()] as MenuItem, '-' as const] : []),
        ['Nouveau dossier', () => btn('dir').click()], ['Nouveau texte', () => btn('txt').click()], '-', ['Tout sélectionner', () => { items.forEach(i => sel.add(i.key)); mark(); }], ...sorts()];
    menu(e.clientX, e.clientY, it);
  };
  // Glisser-déposer : sur un dossier de la grille, de la barre latérale ou du fil d'Ariane, la sélection s'y déplace (Ctrl : copie).
  let dragged: Path[] | null = null;
  grid.ondragstart = e => {
    const k = (e.target as Element).closest<HTMLElement>('.fi')?.dataset.n; if (!k) return;
    if (!sel.has(k)) pick(k, { ctrlKey: false, metaKey: false, shiftKey: false });
    dragged = picked();
    e.dataTransfer!.effectAllowed = 'copyMove';
    e.dataTransfer!.setData('text/plain', dragged.map(p => p.at(-1)).join('\n'));
  };
  grid.ondragend = () => { dragged = null; $$('.drop', B).forEach(x => x.classList.remove('drop')); };
  const target = (e: DragEvent): [HTMLElement, Path] | null => {
    const t = e.target as Element;
    const fi = t.closest<HTMLElement>('.fi[data-dir="1"]');
    if (fi) return [fi, path(fi.dataset.n!)];
    const pl = t.closest<HTMLElement>('.fside [data-k]');
    if (pl) return [pl, [...places[+pl.dataset.k!].path]];
    const cr = t.closest<HTMLElement>('.crumb [data-i]');
    if (cr) return [cr, cur.slice(0, +cr.dataset.i! + 1)];
    return null;
  };
  B.addEventListener('dragover', e => {
    const tg = dragged && target(e);
    $$('.drop', B).forEach(x => x !== tg?.[0] && x.classList.remove('drop'));
    if (!tg || dragged!.some(p => sameOrInside(tg[1], p))) return;
    e.preventDefault(); e.dataTransfer!.dropEffect = e.ctrlKey ? 'copy' : 'move'; tg[0].classList.add('drop');
  });
  B.addEventListener('drop', async e => {
    const tg = dragged && target(e); if (!tg) return;
    e.preventDefault();
    const src = dragged!; dragged = null; tg[0].classList.remove('drop');
    await put(src, tg[1], !e.ctrlKey); r();
  });
  $('.fmain', B).addEventListener('click', async e => {
    const b = (e.target as Element).closest<HTMLElement>('[data-a]'), a = b?.dataset.a; if (!a) return;
    const d = [...cur];
    if (a === 'up') up();
    if (a === 'undo') void undo();
    if (a === 'view') setView({ list: !V().list });
    if (a === 'sort') { const c = b!.getBoundingClientRect(); e.stopPropagation(); setTimeout(() => menu(c.left, c.bottom + 4, sorts())); }
    if (a === 'dir') ask(w.el, 'Nom du dossier', await freeName(d, 'Nouveau dossier', ''), async v => {
      v = v.normalize('NFC');
      if (refuse(v)) return;
      try { const n = await freeName(d, v, ''); sel.clear(); sel.add(n); await fs().mkdir([...d, n]); undoCreate([[...d, n]], 'création'); r(); } catch (err) { fsFail('Création impossible', err); }
    });
    if (a === 'txt') ask(w.el, 'Nom du fichier', await freeName(d, 'Nouveau document', '.txt'), async v => {
      v = v.normalize('NFC');
      if (!/\.[\p{L}\p{N}]+$/u.test(v)) v += '.txt';
      if (refuse(v)) return;
      const names = await fs().list(d).then(l => l.map(x => x.name), () => [] as string[]);
      const n = names.some(x => memeNom(x, v)) ? await freeName(d, v.replace(/\.txt$/i, ''), '.txt') : v;
      try { sel.clear(); sel.add(n); await fs().writeText([...d, n], ''); undoCreate([[...d, n]], 'création'); r(); } catch (err) { fsFail('Création impossible', err); }
    });
    if (a === 'ren') rename();
    if (a === 'del') del();
  });
  w.onclose = thumbs.stop;
  r();
}
