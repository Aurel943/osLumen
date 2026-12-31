import './files.css';
import { $, $$, esc } from '../../core/dom';
import { store } from '../../core/store';
import { G, tile } from '../../core/glyphs';
import { fs, freeName, FsError, isImageName, onSystem, racineDe, removalKind, sameOrInside, segLabel, showPath, type Detail, type Entry, type Path, type Place } from '../../fs';
import { openApp, type Win } from '../../wm/wm';
import { canScan, startScan } from '../../system/security';
import { ask } from '../../wm/dialog';
import { toast } from '../../shell/toast';
import { errText } from '../../system/controls';
import { bytes } from '../../system/info';
import { inTauri } from '../../core/env';
import { DRIVES, closeTel, connectShare, disconnectShare, ejectDrive, openDrive, openTel, shareAddress } from '../../system/drives';
import { openFile, openInLumen, openWithSystem, unzipAsk } from '../openFile';
import { choisirAppli } from '../ouvrirAvec';
import { extHere } from '../../system/extwin';
import { menu, type MenuItem } from '../../shell/contextmenu';
import { fileIco } from '../fileIcon';
import { aVersions } from '../versions';
import { confirmRemove, fsFail } from '../remove';
import { proprietes } from '../proprietes';
import { mettreEnFond } from '../monFond';
import { undo, undoCreate, undoLabel, undoRename } from '../undo';
import { on } from '../../core/bus';
import { decaler, detacher, epingler, estFavori, favoris } from './favoris';
import { lasso, mesures } from '../../shell/lasso';
import { DEPOT, fromOutside, getClip, getDragged, importFiles, isCut, many, paste as coller, pasteLabel, put, same, setDragged, take, type Depot } from './echange';
import { vraiChemin } from '../../fs/systeme';
import { memeNom, nomRefuse, plier } from '../../fs/texte';
import type { Piece } from './accorder';
import { visibles, type Ancre } from './visibles';
import { thumbKey, thumbOf, watchThumbs } from './vignettes';
import { kindOf, sortItems, type Item, type SortKey } from './sort';

/** Nom refusé (/, :, ?…) : l'explique et renvoie true. Les accents et emojis sont acceptés. */
const refuse = (nom: string) => { const r = nomRefuse(nom); if (r) toast('Nom non autorisé', r[0].toUpperCase() + r.slice(1), 'error'); return !!r; };

/** Un seul format pour toutes les lignes : en préparer un par date prendrait l'essentiel du temps d'une longue liste. */
const DATE = new Intl.DateTimeFormat('fr-FR', { dateStyle: 'short', timeStyle: 'short' });
const when = (t: number) => (t ? DATE.format(t) : '—');

/** Affichage choisi, commun à toutes les fenêtres et gardé d'une session à l'autre. */
interface View { list: boolean; sort: SortKey; desc: boolean }
let view: View | null = null;
const V = (): View => (view ??= { list: false, sort: 'name', desc: false, ...store.get<Partial<View>>('files', {}) });
const SORTS: [SortKey, string][] = [['name', 'Nom'], ['mtime', 'Modifié le'], ['kind', 'Type'], ['size', 'Taille']];
/** Résultats de recherche montrés au plus. */
const FOUND = 200;

/** Favori tenu à la souris, pour le ranger ailleurs dans la colonne. */
let favTire: Path | null = null;

/** Explorateur : dossiers usuels et disques externes à gauche, fil d'Ariane, grille ou liste triable, sélection multiple,
 *  recherche dans le dossier, couper/copier/coller, glisser-déposer, annulation. */
export function initFiles(w: Win, start?: unknown): void {
  let cur: Path = Array.isArray(start) ? [...start] : [...fs().special.documents];
  /** Éléments montrés ; la clé est le chemin depuis `cur` (« a.txt », ou « Sous/a.txt » pour un résultat de recherche). */
  let items: Item[] = [], query = '', anchor: string | null = null;
  const sel = new Set<string>();
  w.body.innerHTML = `<div class="fx"><aside class="fside"></aside><section class="fmain">
<div class="fbar fnav"><button data-a="prec" class="ib" title="Précédent (Alt + ←)" aria-label="Précédent"><svg viewBox="0 0 24 24"><path d="M19 12H5M11 6l-6 6 6 6"/></svg></button><button data-a="suiv" class="ib" title="Suivant (Alt + →)" aria-label="Suivant"><svg viewBox="0 0 24 24"><path d="M5 12h14M13 6l6 6-6 6"/></svg></button><button data-a="up" class="ib" title="Dossier parent (Alt + ↑)" aria-label="Dossier parent"><svg viewBox="0 0 24 24"><path d="M12 19V5M6 11l6-6 6 6"/></svg></button><button data-a="undo" class="ib" aria-label="Annuler"><svg viewBox="0 0 24 24"><path d="M8 5 4 9l4 4M4 9h10a5.5 5.5 0 0 1 0 11H9"/></svg></button><div class="crumb"></div><span class="sp"></span><input type="search" class="fq" placeholder="Rechercher ici" aria-label="Rechercher dans ce dossier" autocomplete="off"><button data-a="sort" class="ib" title="Trier" aria-label="Trier"><svg viewBox="0 0 24 24"><path d="M7 5v14M4 16l3 3 3-3M13 7h7M13 12h5M13 17h3"/></svg></button><button data-a="view" class="ib"></button></div>
<div class="fbar"><button data-a="dir">Nouveau dossier</button><button data-a="txt">Nouveau texte</button><button data-a="ren" title="F2">Renommer</button><button data-a="del" title="Suppr">Supprimer</button><span class="fro">Dossier système : lecture seule. Vous pouvez ouvrir et copier, pas modifier.</span></div><div class="fgrid" tabindex="0"></div><div class="fstat"></div></section></div>`;
  const B = w.body, side = $('.fside', B), grid = $('.fgrid', B), crumb = $('.crumb', B), stat = $('.fstat', B), q = $<HTMLInputElement>('.fq', B);
  const btn = (a: string) => $<HTMLButtonElement>(`[data-a=${a}]`, B);
  const path = (k: string): Path => [...cur, ...k.split('/')];
  const picked = (): Path[] => items.filter(i => sel.has(i.key)).map(i => path(i.key));
  /** Dossier système affiché : rien ne s'y crée ni ne s'y change. */
  const fige = () => onSystem(cur);
  let interdit = false, places: Place[] = [], favs: (Place & { la: boolean })[] = [], token = 0;
  /** Dossiers déjà vus, pour Précédent et Suivant, avec la place et l'élément choisi. */
  interface Vue { p: Path; y: number; ou: Ancre | null; sel: string[] }
  const avant: Vue[] = [], apres: Vue[] = [];
  let remettre: Vue | null = null;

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
    let v: Item[], non = false;
    try { v = await (query ? find() : read()); }
    catch (e) { if (t !== token) return; if (fige() && e instanceof FsError && e.code === 'denied') { non = true; v = []; } else { cur = [...fs().special.documents]; sel.clear(); v = await read().catch(() => []); } }
    const [pl, fv] = await Promise.all([fs().places(), Promise.all(favoris().map(async p => ({ path: p, label: segLabel(p.at(-1)!), la: !!(await fs().stat(p).catch(() => null))?.dir })))]);
    if (t !== token) return;
    interdit = non; places = pl; favs = fv; items = sortItems(v, V().sort, V().desc);
    const la = new Set(items.map(i => i.key));
    for (const k of [...sel]) if (!la.has(k)) sel.delete(k);
    // Dossier usuel le plus précis qui contient le dossier courant.
    const sys = fs().systeme ?? [];
    const here: Place | undefined = [...places, ...favs, ...sys].filter(p => sameOrInside(cur, p.path) && racineDe(cur) === racineDe(p.path)).sort((a, b) => b.path.length - a.path.length)[0];
    const row = (p: Place, i: number, label = p.label, net = false, tel = false) => `<button data-k="${i}" class="${p === here ? 'on' : ''}">${p.disk ? tile(net && !tel ? '#3d8f9e' : '#4f8f6b', tel ? G.tel : net ? G.net : G.usb, 20) : tile('#f2b33d', G.dir, 20)}<span>${esc(label)}</span></button>`;
    /** Disque ou partage : son dossier s'il est ouvert, sinon de quoi l'ouvrir ; et un bouton pour l'éjecter ou le fermer. */
    const drive = (d: (typeof DRIVES)[number], i: number) => {
      const k = places.findIndex(p => p.path[0] === d.seg), out = d.net ? 'Fermer' : 'Éjecter';
      const vide = !d.usable && !d.encrypted, tip = d.tel ? (d.mount ? 'Téléphone branché en USB' : 'Déverrouillez le téléphone, puis cliquez') : vide ? 'Disque vide : cliquez pour le formater' : d.net ? (d.mount ? 'Dossier partagé du réseau' : 'Fermé : cliquez pour vous connecter') : d.encrypted ? 'Disque chiffré : il ne peut pas être ouvert ici' : `${bytes(d.size)}${d.free === null ? '' : ` · ${bytes(d.free)} libres`}`;
      return `<div class="drv" title="${esc(tip)}">${d.seg && k >= 0 ? row(places[k], k, d.name, d.net, d.tel) : `<button data-m="${i}"${d.usable || vide ? '' : ' disabled'}>${tile('#8796a8', d.tel ? G.tel : d.net ? G.net : G.usb, 20)}<span>${esc(d.name)}</span></button>`}${d.mount ? `<button class="ej" data-e="${i}" title="${out}" aria-label="${out} ${esc(d.name)}"><svg viewBox="0 0 24 24"><path d="M12 5l7 9H5zM5 18.5h14"/></svg></button>` : ''}</div>`;
    };
    const disks = DRIVES.map((d, i) => (d.net ? '' : drive(d, i))).join(''), nets = DRIVES.map((d, i) => (d.net && !d.tel ? drive(d, i) : '')).join(''), tels = DRIVES.map((d, i) => (d.tel ? drive(d, i) : '')).join('');
    const fav = favs.map((p, i) => `<button data-f="${i}" draggable="true" class="fav${p === here ? ' on' : ''}${p.la ? '' : ' abs'}" title="${esc(p.la ? showPath(p.path) : 'Introuvable : dossier supprimé, ou disque débranché')}">${tile('#f2b33d', G.dir, 20)}<span>${esc(p.label)}</span></button>`).join('');
    side.innerHTML = places.map((p, i) => (p.disk ? '' : row(p, i))).join('') + (fav && `<h4>Favoris</h4>${fav}`) + '<div class="favx" hidden>Déposer ici pour épingler</div>' + (disks && `<h4>Disques externes</h4>${disks}`) + (tels && `<h4>Téléphones</h4>${tels}`)
      + (inTauri() ? `<h4>Réseau</h4>${nets}<button data-net>${tile('#3d8f9e', G.net, 20)}<span>Partages réseau…</span></button>` : '')
      // Les raccourcis ne s'ajoutent qu'une fois dans le système : la colonne reste courte le reste du temps.
      + (sys.length ? `<h4>Système</h4>${(fige() ? sys : sys.slice(0, 1)).map((p, i) => `<button data-y="${i}" class="${p === here ? 'on' : ''}">${tile('#6b7686', G.monitor, 20)}<span>${esc(fige() ? p.label : 'Dossiers système')}</span></button>`).join('')}` : '');
    B.firstElementChild!.classList.toggle('fige', fige());
    w.arg = [...cur];
    crumb.innerHTML = cur.map((p, i) => `<button data-i="${i}">${esc(segLabel(p))}</button>`).join('<span>›</span>');
    paint(remettre?.ou ?? remettre?.y); remettre = null;
    btn('prec').disabled = !avant.length; btn('suiv').disabled = !apres.length;
    btn('up').disabled = cur.length <= 1 && !(fs().kind === 'tauri' && cur.length === 1);
    w.title((cur.length ? segLabel(cur.at(-1)!) : here?.label ?? 'Fichiers') + ' – Fichiers');
  };
  /** Aperçus : l'icône d'une image devient l'image elle-même. */
  const key = (i: Item) => thumbKey(path(i.key), i.mtime, i.size);
  const thumb = (url: string) => `<img class="fth" src="${url}" alt="" draggable="false">`;
  const pic = (i: Item, s: number) => { const u = i.e.image ? thumbOf(key(i)) : ''; return u ? thumb(u) : fileIco(i.e, s); };
  const thumbs = watchThumbs(grid, el => { const i = items.find(x => x.key === el.dataset.n); return i ? { path: path(i.key), key: key(i), size: i.size } : null; },
    (el, url) => { const ico = (el.querySelector('.nm') ?? el).firstElementChild; if (ico) ico.outerHTML = thumb(url); });
  // Tout est neuf : les images d'avant ne sont plus suivies. Pendant un glissé, l'élément tenu doit rester dans la page.
  const vis = visibles(grid, l => (l ? thumbs.scan(l) : thumbs.scan()), () => !!getDragged());
  /** Amène un élément à l'écran, avec le clavier si demandé. */
  const amener = (i: number, clavier = true) => { const el = vis.voir(i); if (clavier) el?.focus(); el?.scrollIntoView({ block: 'nearest' }); };
  /** Grille ou liste : seuls les éléments ajoutés, modifiés ou retirés sont touchés. `ou` : voir `Visibles.poser`. */
  const paint = (ou?: Ancre | number) => {
    // Des résultats de recherche ont besoin de leur dossier : toujours en liste.
    const list = V().list || !!query;
    grid.classList.toggle('list', list);
    grid.classList.toggle('found', !!query);
    const tete = () => `<div class="fhead">${SORTS.map(([k, n]) => `<button data-s="${k}"${V().sort === k ? ` aria-pressed="true"` : ''}>${n}${V().sort === k ? (V().desc ? ' ↓' : ' ↑') : ''}</button>`).join('')}</div>`;
    const el = (i: Item) => {
      const c = `fi${sel.has(i.key) ? ' on' : ''}${isCut(path(i.key)) ? ' cut' : ''}`, at = `class="${c}" data-n="${esc(i.key)}" data-dir="${i.e.dir ? 1 : ''}"${i.e.image ? ' data-img' : ''} aria-pressed="${sel.has(i.key)}" draggable="true"`;
      return list
        ? `<button ${at}><span class="nm">${pic(i, 22)}<span>${esc(i.e.name)}${i.where ? `<small>${esc(i.where)}</small>` : ''}</span></span><span>${when(i.mtime)}</span><span>${kindOf(i.e)}</span><span class="sz">${i.e.dir ? '' : bytes(i.size)}</span></button>`
        : `<button ${at}>${pic(i, 48)}<span>${esc(i.e.name)}</span></button>`;
    };
    // « / » en tête : aucun fichier ne porte ces clés. Le dossier compte dans la marque : deux dossiers peuvent avoir le même nom de fichier.
    const ici = `${list}|${cur.join('/')}`, vide = query ? 'Aucun résultat dans ce dossier.' : interdit ? 'Ce dossier est réservé à l’administrateur.' : 'Ce dossier est vide.';
    const montres = items, piece = (n: number): Piece => { const i = montres[n]; return { cle: i.key, marque: `${ici}|${i.e.dir}|${i.mtime}|${i.size}|${i.where}`, html: () => el(i) }; };
    vis.poser({ cles: items.map(i => i.key), genre: ici, liste: list, piece, tete: list ? { cle: '/tete', marque: `${V().sort}|${V().desc}`, html: tete } : undefined,
      vide: { cle: '/vide', marque: vide, html: () => `<p class="empty">${vide}</p>` } }, ou);
    // La sélection est partie ailleurs (élément créé, collé, renommé) : les flèches repartent d'elle, pas de l'ancien élément.
    const f = document.activeElement as HTMLElement | null;
    if (f?.dataset.n !== undefined && sel.size && !sel.has(f.dataset.n) && grid.contains(f)) f.blur();
    const v = btn('view');
    v.title = V().list ? 'Afficher en icônes' : 'Afficher en liste'; v.setAttribute('aria-label', v.title);
    v.innerHTML = V().list ? '<svg viewBox="0 0 24 24"><path d="M5 5h5v5H5zM14 5h5v5h-5zM5 14h5v5H5zM14 14h5v5h-5z"/></svg>' : '<svg viewBox="0 0 24 24"><path d="M4 6h16M4 12h16M4 18h16"/></svg>';
    mark();
  };
  /** Barre d'état et boutons qui dépendent de la sélection. */
  const status = () => {
    const s = items.filter(i => sel.has(i.key)), size = s.reduce((a, i) => a + i.size, 0);
    const picks = !s.length ? '' : s.length === 1 ? ` · « ${s[0].e.name} » sélectionné${s[0].e.dir ? '' : ` (${bytes(size)})`}` : ` · ${s.length} sélectionnés${size ? ` (${bytes(size)})` : ''}`;
    const clip = getClip();
    stat.textContent = `${query && items.length >= FOUND ? `${FOUND} premiers résultats` : many(items.length)}${picks}${clip?.items.length ? ` · ${clip.items.length === 1 ? `« ${clip.items[0].at(-1)} » ${clip.cut ? 'coupé' : 'copié'}` : `${many(clip.items.length)} ${clip.cut ? 'coupés' : 'copiés'}`}` : ''}`;
    btn('del').textContent = s.length && removalKind(path(s[0].key)) === 'deleted' ? 'Supprimer définitivement' : 'Supprimer';
    btn('ren').disabled = sel.size !== 1; btn('del').disabled = !sel.size;
    const u = undoLabel(), b = btn('undo');
    b.disabled = !u; b.title = u ? `Annuler : ${u} (Ctrl + Z)` : 'Rien à annuler';
  };
  /** La sélection change sur place : reconstruire la grille casserait le double-clic. */
  const mark = () => {
    const coupe = !!getClip()?.cut;
    $$('.fi', grid).forEach(x => {
      const k = x.dataset.n!, s = sel.has(k);
      if (x.classList.contains('on') !== s) { x.classList.toggle('on', s); x.setAttribute('aria-pressed', String(s)); }
      x.classList.toggle('cut', coupe && isCut(path(k)));
    });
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
  const vue = (): Vue => ({ p: cur, y: grid.scrollTop, ou: vis.ancre(), sel: [...sel] });
  const poser = (p: Path, s: string[] = []) => { cur = p; sel.clear(); s.forEach(k => sel.add(k)); anchor = s[0] ?? null; query = q.value = ''; grid.scrollTop = 0; return r(); };
  const go = (p: Path, s: string[] = []) => {
    if (same(p, cur) && !query) { s.forEach(k => sel.add(k)); return r(); }
    avant.push(vue()); if (avant.length > 60) avant.shift(); apres.length = 0;
    return poser(p, s);
  };
  const histo = (de: Vue[], vers: Vue[]) => { const v = de.pop(); if (!v) return; vers.push(vue()); remettre = v; void poser(v.p, v.sel); };
  const recule = () => histo(avant, apres), avance = () => histo(apres, avant);
  side.onclick = e => {
    const b = (e.target as Element).closest<HTMLElement>('button'); if (!b) return;
    if (b.dataset.k) go([...places[+b.dataset.k].path]);
    else if (b.dataset.f) { const f = favs[+b.dataset.f]; if (f.la) go([...f.path]); else toast('Dossier introuvable', `« ${f.label} » a été supprimé, ou son disque est débranché. Un clic ici le retire des favoris.`, 'notif', () => detacher(f.path)); }
    else if (b.dataset.y) go([...fs().systeme![+b.dataset.y].path]);
    else if ('net' in b.dataset) openApp('network');
    else if (b.dataset.m && DRIVES[+b.dataset.m].tel) {
      (b as HTMLButtonElement).disabled = true;
      openTel(DRIVES[+b.dataset.m]).then(s => go([s]), x => { (b as HTMLButtonElement).disabled = false; toast('Téléphone fermé', errText(x), 'error'); });
    }
    else if (b.dataset.m && !DRIVES[+b.dataset.m].usable) { const d = DRIVES[+b.dataset.m]; void import('../formater').then(m => m.formater(w.el, d)); }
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
      if (d.tel) void closeTel(d); else if (d.net) disconnectShare(d, false).catch(x => toast('Fermeture impossible', errText(x), 'error')); else void ejectDrive(d);
    }
  };
  // Menu d'un disque : l'ouvrir, l'éjecter, le formater.
  side.oncontextmenu = e => {
    const l = (e.target as Element).closest<HTMLElement>('[data-f],[data-k]');
    if (l && !l.closest('.drv')) {
      e.preventDefault();
      const i = +(l.dataset.f ?? l.dataset.k)!, p = l.dataset.f ? favs[i] : places[i];
      menu(e.clientX, e.clientY, [['Ouvrir', () => l.click()], ['Ouvrir dans une nouvelle fenêtre', () => openApp('files', [...p.path]), { off: l.dataset.f ? !favs[i].la : false }],
        ...(l.dataset.f ? ['-', ['Monter', () => decaler(p.path, -1), { off: !i }], ['Descendre', () => decaler(p.path, 1), { off: i === favs.length - 1 }], '-', ['Retirer des favoris', () => detacher(p.path)]] as MenuItem[] : [])]);
      return;
    }
    const b = (e.target as Element).closest<HTMLElement>('.drv'), x = b && $<HTMLElement>('[data-e],[data-m]', b); if (!x) return;
    e.preventDefault();
    const d = DRIVES[+(x.dataset.e ?? x.dataset.m)!], net = d.net;
    menu(e.clientX, e.clientY, [...(d.usable ? [['Ouvrir', () => b.querySelector<HTMLElement>('button')!.click()] as MenuItem] : []), ...(d.mount ? [[net ? 'Fermer' : 'Éjecter', () => b.querySelector<HTMLElement>('[data-e]')!.click()] as MenuItem] : []),
      ...(net ? [] : ['-', ['Formater…', () => { if (cur[0] === d.seg) void go([...fs().special.documents]); void import('../formater').then(m => m.formater(w.el, d)); }, { rouge: true }]] as MenuItem[])]);
  };
  // Favoris : ranger à la souris, ou épingler un dossier déposé dans la zone prévue.
  const zoneFav = () => $('.favx', side);
  const marquerFav = (el?: Element | null) => { $$('.avant,.favx.drop', side).forEach(x => x !== el && x.classList.remove('avant', 'drop')); };
  /** Place où tomberait le favori tenu : avant celui-ci, ou à la fin. */
  const placeFav = (e: DragEvent): number => { const l = $$('.fav', side), i = l.findIndex(x => { const c = x.getBoundingClientRect(); return e.clientY < c.top + c.height / 2; }); return i < 0 ? l.length : i; };
  side.ondragstart = e => {
    const i = (e.target as Element).closest<HTMLElement>('[data-f]')?.dataset.f; if (!i) { e.preventDefault(); return; }
    favTire = favs[+i].path; e.dataTransfer!.effectAllowed = 'move'; e.dataTransfer!.setData('text/plain', favs[+i].label);
  };
  side.ondragend = () => { favTire = null; marquerFav(); };
  side.addEventListener('dragover', e => {
    const z = (e.target as Element).closest('.favx');
    if (favTire) { const x = $$('.fav', side)[placeFav(e)] ?? null; marquerFav(x); x?.classList.add('avant'); }
    else if (z && getDragged()) { marquerFav(z); z.classList.add('drop'); }
    else return;
    e.preventDefault(); e.stopPropagation(); e.dataTransfer!.dropEffect = 'move';
  });
  side.addEventListener('dragleave', () => marquerFav());
  side.addEventListener('drop', e => {
    const z = (e.target as Element).closest('.favx'), l = getDragged();
    if (favTire) { const p = favTire; favTire = null; epingler([p], placeFav(e)); }
    else if (z && l) { setDragged(null); zoneFav().hidden = true; void Promise.all(l.map(async p => ((await fs().stat(p))?.dir ? [p] : []))).then(x => epingler(x.flat())); }
    else return;
    marquerFav(); e.preventDefault(); e.stopPropagation();
  });
  crumb.onclick = e => { const b = (e.target as Element).closest<HTMLElement>('[data-i]'); if (b) go(cur.slice(0, +b.dataset.i! + 1)); };
  // Icônes ou liste : le même fichier reste en haut. Nouveau tri : la même hauteur.
  const setView = (v: Partial<View>) => { const x = 'list' in v ? vis.ancre() : null, ou = x ? { ...x, ecart: Math.max(x.ecart, v.list ? 34 : 0) } : grid.scrollTop; Object.assign(V(), v); store.set('files', V()); items = sortItems(items, V().sort, V().desc); paint(ou); };
  // Clic dans le vide : rectangle de sélection.
  grid.addEventListener('pointerdown', e => {
    if (e.pointerType === 'touch' || (e.target as Element).closest('.fi,.fhead')) return;
    let garde: string[] = [];
    lasso(grid, e, { viser: () => { const m = vis.touches ? null : mesures(grid, $$('.fi', grid)); return b => (m ? m(b).map(x => x.dataset.n!) : vis.touches?.(b).map(i => items[i].key) ?? []); }, debut: a => { garde = a ? [...sel] : []; }, choisir: l => { sel.clear(); garde.forEach(k => sel.add(k)); l.forEach(k => sel.add(k)); anchor = l[0] ?? null; mark(); } });
  });
  // Boutons latéraux de la souris : précédent et suivant. Clic du milieu : dossier dans une nouvelle fenêtre.
  B.addEventListener('mouseup', e => { if (e.button === 3) { e.preventDefault(); recule(); } else if (e.button === 4) { e.preventDefault(); avance(); } });
  B.addEventListener('auxclick', e => { if (e.button !== 1) return; const c = cible(e.target as Element); if (c) { e.preventDefault(); openApp('files', c[1]); } });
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
    if (e.key === 'ArrowDown' || e.key === 'Enter') { e.preventDefault(); amener(0); }
    // Les touches de la saisie ne pilotent pas la liste (Suppr, Ctrl + V…).
    if (e.key !== 'Escape' && !e.altKey) e.stopPropagation();
  };

  const del = () => { if (fige()) return; const l = picked(); if (l.length) confirmRemove(w.el, l, () => sel.clear()); };
  const rename = () => {
    if (sel.size !== 1 || fige()) return;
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
  const prendre = (cut: boolean) => take(picked(), cut);
  /** Choisit les éléments qui viennent d'arriver dans ce dossier. */
  const montrer = (l: Path[]) => { const ici = l.filter(p => same(p.slice(0, -1), cur)); if (ici.length) { sel.clear(); ici.forEach(p => sel.add(p.at(-1)!)); anchor = ici[0].at(-1)!; } return r(); };
  const paste = async () => { await montrer(await coller([...cur])); amener(items.findIndex(i => sel.has(i.key)), false); };
  const open = async (k: string) => { const p = path(k), st = await fs().stat(p); if (st?.dir) go(p); else openFile(p); };
  /** Ouvre toute la sélection : un dossier seul ici, plusieurs dans de nouvelles fenêtres. */
  const openAll = () => {
    const l = items.filter(i => sel.has(i.key));
    if (l.length === 1) return void open(l[0].key);
    const tout = () => l.forEach(i => (i.e.dir ? openApp('files', path(i.key)) : openFile(path(i.key))));
    if (l.length > 8) ask(w.el, `Ouvrir ${l.length} éléments ?`, null, tout); else tout();
  };
  const up = () => { if (cur.length > 1 || (fs().kind === 'tauri' && cur.length)) { const de = cur.at(-1)!; void go(cur.slice(0, -1), [de]); } };
  /** Flèches : élément voisin, dans l'ordre affiché. */
  const step = (key: string, e: KeyboardEvent) => {
    const f = $('.fi', grid); if (!f) return;
    // Le dernier élément choisi compte avant celui qui a le clavier.
    const act = document.activeElement as HTMLElement | null, num = (k?: string | null) => items.findIndex(i => i.key === k);
    const at = act?.classList.contains('fi') && grid.contains(act) ? num(act.dataset.n) : vis.clavier() >= 0 ? vis.clavier() : num(anchor), cols = vis.colonnes(), n = items.length - 1;
    const page = cols * Math.max(1, Math.floor(grid.clientHeight / f.offsetHeight) - 1);
    const d = { ArrowLeft: -1, ArrowRight: 1, ArrowUp: -cols, ArrowDown: cols, PageUp: -page, PageDown: page, Home: -1e9, End: 1e9 }[key]!, i = at < 0 ? 0 : Math.max(0, Math.min(n, at + d)), k = items[i].key;
    amener(i);
    if (e.shiftKey) { const a = anchor ?? k; sel.clear(); range(a, k); return mark(); }
    pick(k, { ctrlKey: false, metaKey: false, shiftKey: false });
  };
  /** Lettres tapées à la suite : choisit le premier nom qui commence ainsi. */
  let tape = '', tapeT = 0;
  const vers = (c: string) => {
    clearTimeout(tapeT); tapeT = window.setTimeout(() => { tape = ''; }, 900);
    // La même lettre répétée passe au suivant.
    const rep = tape && [...tape].every(x => x === c); if (!rep) tape += c;
    const s = plier(rep ? c : tape), de = items.findIndex(i => i.key === anchor), n = items.length;
    for (let j = 0; j < n; j++) {
      const i = items[(de + (rep ? 1 : 0) + j + (de < 0 ? 1 : 0) + n) % n];
      if (plier(i.e.name).startsWith(s)) { pick(i.key, { ctrlKey: false, metaKey: false, shiftKey: false }); amener(items.indexOf(i)); return; }
    }
  };
  w.onkey = e => {
    if ($('.dlg', w.el)) return;
    const k = e.key.toLowerCase(), mod = e.ctrlKey || e.metaKey, surBouton = !!(e.target as Element).closest?.('.fbar,.fside,.fhead');
    if (e.altKey && !mod) {
      if (k === 'arrowleft') recule(); else if (k === 'arrowright') avance(); else if (k === 'arrowup') up(); else if (k === 'enter') void proprietes(w.el, sel.size ? picked() : [[...cur]]); else return;
      e.preventDefault(); return;
    }
    if (e.key === 'F5') void r();
    else if (mod && e.shiftKey && k === 'n') btn('dir').click();
    else if (mod && !e.shiftKey && k === 'n') openApp('files', [...cur]);
    else if (e.key === 'Delete') del();
    else if (e.key === 'Backspace') up();
    else if (e.key === 'F2') rename();
    else if (e.key === 'Enter' && sel.size && !surBouton) openAll();
    else if (/^(Arrow|Page|Home$|End$)/.test(e.key) && !mod) step(e.key, e);
    else if (e.key === 'Escape' && sel.size) { sel.clear(); mark(); }
    else if (mod && k === 'a') { items.forEach(i => sel.add(i.key)); mark(); }
    else if (mod && k === 'c') prendre(false);
    else if (mod && k === 'x') prendre(true);
    else if (mod && k === 'v') void paste();
    else if (mod && k === 'z') void undo();
    else if (mod && k === 'f') { q.focus(); q.select(); }
    else if (!mod && e.key.length === 1 && e.key !== ' ' && !surBouton && items.length) vers(e.key);
    else return;
    e.preventDefault();
  };
  /** Site : enregistre le fichier sur l'appareil. */
  const telecharger = async (p: Path) => {
    try {
      const u = isImageName(p.at(-1)!) ? await fs().readImage(p) : URL.createObjectURL(new Blob([(await fs().readBytes(p)) as BlobPart]));
      const a = document.createElement('a'); a.href = u; a.download = p.at(-1)!; a.click(); if (u.startsWith('blob:')) setTimeout(() => URL.revokeObjectURL(u), 10_000);
    } catch (e) { fsFail('Téléchargement impossible', e); }
  };
  const zip = async (p: Path) => {
    toast('Compression en cours…', p.at(-1), null);
    try { const { compressZip } = await import('../../fs/archive'); let l = 0; const n = await compressZip(p, x => { l = x; }); sel.clear(); sel.add(n); r(); toast('Archive créée', n + (l ? ` · sans ${l} fichier${l > 1 ? 's' : ''} caché${l > 1 ? 's' : ''}` : '')); }
    catch (err) { toast('Compression impossible', errText(err), 'error'); }
  };
  const sorts = (): MenuItem[] => [...SORTS.map(([k, n]): MenuItem => [n, () => setView({ sort: k }), { on: V().sort === k }]), '-', [V().desc ? 'Ordre croissant' : 'Ordre décroissant', () => setView({ desc: !V().desc })]];
  // Menu contextuel : sur un élément (ou toute la sélection), ou dans le vide du dossier.
  grid.oncontextmenu = e => {
    e.preventDefault();
    const k = (e.target as Element).closest<HTMLElement>('.fi')?.dataset.n;
    if (!k || !sel.has(k)) pick(k ?? null, { ctrlKey: false, metaKey: false, shiftKey: false });
    const p = k ? path(k) : cur, one = sel.size === 1, session = extHere(), isDir = !!k && !!items.find(i => i.key === k)?.e.dir, u = undoLabel();
    const epingle = (x: Path): MenuItem => (estFavori(x) ? ['Retirer des favoris', () => detacher(x)] : ['Épingler dans les favoris', () => epingler([x])]);
    const chemin: MenuItem = ['Copier le chemin', () => { const t = vraiChemin(p); navigator.clipboard.writeText(t).then(() => toast('Chemin copié', t, null), () => toast('Copie impossible', t, 'error')); }];
    // Dossiers système : seulement ce qui ne change rien.
    if (fige()) return menu(e.clientX, e.clientY, k
      ? [...(one ? [['Ouvrir', () => open(k), { k: 'Entrée' }], ...(isDir ? [['Ouvrir dans une nouvelle fenêtre', () => openApp('files', p)], epingle(p)] : []),
        ...(query ? [['Ouvrir l’emplacement', () => void go(p.slice(0, -1), [p.at(-1)!])]] : [])] as MenuItem[] : [['Ouvrir la sélection', openAll]] as MenuItem[]), '-',
        ['Copier', () => prendre(false), { k: 'Ctrl + C' }], ...(one ? [chemin] : []), '-', ['Propriétés', () => void proprietes(w.el, picked()), { k: 'Alt + Entrée' }]]
      : [['Tout sélectionner', () => { items.forEach(i => sel.add(i.key)); mark(); }, { k: 'Ctrl + A', off: !items.length }], ['Actualiser', () => void r(), { k: 'F5' }], '-', ...sorts(), '-', epingle([...cur]), chemin, ['Propriétés du dossier', () => void proprietes(w.el, [[...cur]])]]);
    const it: MenuItem[] = k
      ? [...(!one ? [['Ouvrir la sélection', openAll], '-'] as MenuItem[] : [['Ouvrir', () => open(k), { k: 'Entrée' }], ...(isDir ? [['Ouvrir dans une nouvelle fenêtre', () => openApp('files', p)]] : []),
        ...(query ? [['Ouvrir l’emplacement', () => { const d = p.slice(0, -1); go(d); sel.add(p.at(-1)!); }]] : []),
        ...(fs().kind === 'tauri' && !isDir ? [session ? ['Ouvrir avec…', () => void choisirAppli(w.el, p, !!items.find(i => i.key === k)?.e.image, openInLumen)] : ['Ouvrir avec l’appli de l’ordinateur', () => openWithSystem(p)]] : []),
        ...(/\.zip$/i.test(k) ? [['Extraire ici', () => unzipAsk(p, w.el)]] : []),
        ...(isImageName(p.at(-1)!) && !isDir ? [['Utiliser comme fond d’écran', () => void mettreEnFond(p)]] : []),
        ...(!isDir ? [['Envoyer au téléphone', () => openApp('telephone', picked())] as MenuItem] : []),
        ...(isDir && !places.some(x => same(x.path, p)) ? [estFavori(p) ? ['Retirer des favoris', () => detacher(p)] : ['Épingler dans les favoris', () => epingler([p])]] as MenuItem[] : []),
        ['Compresser en .zip', () => zip(p)], ...(canScan() ? [['Rechercher des virus', () => { openApp('security'); void startScan('choix', p.join('/')); }]] : []), '-'] as MenuItem[]),
        ['Couper', () => prendre(true), { k: 'Ctrl + X' }], ['Copier', () => prendre(false), { k: 'Ctrl + C' }], ...(isDir && one && pasteLabel() ? [['Coller dans ce dossier', () => void coller(p).then(() => r())] as MenuItem] : []),
        ...(fs().kind === 'browser' && !isDir && one ? [['Télécharger sur cet appareil', () => void telecharger(p)] as MenuItem] : []), '-',
        ...(one ? [['Renommer', rename, { k: 'F2' }] as MenuItem] : []), [removalKind(p) === 'deleted' ? 'Supprimer définitivement' : 'Supprimer', del, { k: 'Suppr', rouge: true }], '-', ...(one && aVersions(p) ? [[isDir ? 'Fichiers disparus…' : 'Versions précédentes…', () => openApp('versions', p)] as MenuItem] : []), ['Propriétés', () => void proprietes(w.el, picked()), { k: 'Alt + Entrée' }]]
      : [[pasteLabel() ?? 'Coller', () => void paste(), { k: 'Ctrl + V', off: !getClip() }], '-',
        ...(u ? [[`Annuler : ${u}`, () => void undo(), { k: 'Ctrl + Z' }] as MenuItem, '-' as const] : []),
        ['Nouveau dossier', () => btn('dir').click(), { k: 'Ctrl + Maj + N' }], ['Nouveau texte', () => btn('txt').click()], '-', ['Tout sélectionner', () => { items.forEach(i => sel.add(i.key)); mark(); }, { k: 'Ctrl + A', off: !items.length }], ['Actualiser', () => void r(), { k: 'F5' }], '-', ...sorts(), '-', ...(cur.length && !places.some(x => same(x.path, cur)) ? [estFavori(cur) ? ['Retirer ce dossier des favoris', () => detacher([...cur])] : ['Épingler ce dossier dans les favoris', () => epingler([[...cur]])]] as MenuItem[] : []), ...(aVersions(cur) ? [['Fichiers disparus…', () => openApp('versions', [...cur])] as MenuItem] : []), ['Propriétés du dossier', () => void proprietes(w.el, [[...cur]])]];
    menu(e.clientX, e.clientY, it);
  };
  // Glisser-déposer : sur un dossier (grille, colonne, fil d'Ariane) ou dans le vide d'une autre fenêtre Fichiers. Ctrl : copie.
  grid.ondragstart = e => {
    const k = (e.target as Element).closest<HTMLElement>('.fi')?.dataset.n; if (!k) return;
    if (!sel.has(k)) pick(k, { ctrlKey: false, metaKey: false, shiftKey: false });
    const l = picked(); setDragged(l);
    // Un instant plus tard : changer la page pendant le départ du glissé l'arrêterait.
    if (items.some(i => i.e.dir && sel.has(i.key))) setTimeout(() => { if (getDragged()) zoneFav().hidden = false; });
    e.dataTransfer!.effectAllowed = 'copyMove';
    e.dataTransfer!.setData('text/plain', l.map(p => p.at(-1)).join('\n'));
    if (l.length > 1) { const g = document.createElement('div'); g.className = 'fglisse'; g.textContent = many(l.length); document.body.append(g); e.dataTransfer!.setDragImage(g, -12, -8); setTimeout(() => g.remove()); }
  };
  const eteindre = () => $$('.drop', B).forEach(x => x.classList.remove('drop'));
  grid.ondragend = () => { setDragged(null); eteindre(); zoneFav().hidden = true; };
  /** Dossier sous la souris ; le dossier affiché, dans le vide. */
  const cible = (t: Element): [HTMLElement, Path] | null => {
    const fi = t.closest<HTMLElement>('.fi[data-dir="1"]');
    if (fi) return [fi, path(fi.dataset.n!)];
    const pl = t.closest<HTMLElement>('.fside [data-k]');
    if (pl) return [pl, [...places[+pl.dataset.k!].path]];
    const fv = t.closest<HTMLElement>('.fside [data-f]');
    if (fv) return favs[+fv.dataset.f!].la ? [fv, [...favs[+fv.dataset.f!].path]] : null;
    const cr = t.closest<HTMLElement>('.crumb [data-i]');
    if (cr) return [cr, cur.slice(0, +cr.dataset.i! + 1)];
    return null;
  };
  /** Où ces éléments peuvent aller, d'après ce qui est sous la souris. */
  const depot = (t: Element, l: Path[] | null, copie: boolean): [HTMLElement, Path] | null => {
    const c = cible(t) ?? (!query && t.closest('.fgrid') ? [grid, [...cur]] as [HTMLElement, Path] : null);
    if (c && onSystem(c[1])) return null;
    if (!c || !l) return c;
    if (l.some(p => sameOrInside(c[1], p)) || (!copie && l.every(p => same(p.slice(0, -1), c[1])))) return null;
    return c;
  };
  const allumer = (el?: HTMLElement) => { $$('.drop', B).forEach(x => x !== el && x.classList.remove('drop')); el?.classList.add('drop'); };
  /** Dossier survolé un moment pendant le glissé : il s'ouvre, comme dans la colonne et le fil d'Ariane. */
  let survol: HTMLElement | null = null, survolT = 0;
  const attendre = (c: [HTMLElement, Path] | null) => {
    if (c?.[0] === survol) return;
    clearTimeout(survolT); survol = c && c[0] !== grid ? c[0] : null;
    if (survol && c) survolT = window.setTimeout(() => { survol = null; void go(c[1]); }, 1100);
  };
  B.addEventListener('dragover', e => {
    const l = getDragged(), dehors = fromOutside(e); if (!l && !dehors) return;
    const tg = depot(e.target as Element, l, e.ctrlKey || dehors);
    allumer(tg?.[0]); attendre(tg);
    if (!tg) return;
    e.preventDefault(); e.stopPropagation(); e.dataTransfer!.dropEffect = dehors || e.ctrlKey ? 'copy' : 'move';
  });
  B.addEventListener('dragleave', e => { if (!B.contains(e.relatedTarget as Node | null)) { eteindre(); attendre(null); } });
  B.addEventListener('drop', async e => {
    const l = getDragged(), dehors = fromOutside(e); if (!l && !dehors) return;
    const tg = depot(e.target as Element, l, e.ctrlKey || dehors); eteindre(); attendre(null);
    if (!tg) return;
    e.preventDefault(); e.stopPropagation(); setDragged(null);
    await montrer(l ? await put(l, tg[1], !e.ctrlKey) : await importFiles([...e.dataTransfer!.files], tg[1]));
  });
  // Icônes du bureau déposées dans cette fenêtre.
  let depotT = 0;
  B.addEventListener(DEPOT, e => {
    const d = (e as CustomEvent<Depot>).detail, tg = depot(e.target as Element, d.paths, d.copie);
    clearTimeout(depotT); eteindre(); attendre(d.lacher ? null : tg);
    if (!tg) return;
    d.pris = true;
    if (d.lacher) { void put(d.paths, tg[1], !d.copie).then(montrer); return; }
    tg[0].classList.add('drop');
    // La souris sortie de la fenêtre n'envoie plus rien : l'encadré s'éteint tout seul.
    depotT = window.setTimeout(() => { eteindre(); attendre(null); }, 1500);
  });
  $('.fmain', B).addEventListener('click', async e => {
    const b = (e.target as Element).closest<HTMLElement>('[data-a]'), a = b?.dataset.a; if (!a) return;
    const d = [...cur];
    if (fige() && (a === 'dir' || a === 'txt')) return;
    if (a === 'prec') recule();
    if (a === 'suiv') avance();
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
  const fin = on('clip', mark), finH = on('historique', status), finF = on('favoris', () => void r());
  w.onclose = () => { thumbs.stop(); vis.stop(); fin(); finH(); finF(); clearTimeout(survolT); };
  r();
}
