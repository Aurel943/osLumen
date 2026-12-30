/**
 * Bureau : applis choisies et fichiers du dossier Bureau, dans une grille. Sélection au rectangle (clic gauche dans le
 * vide puis glisser), avec Ctrl ou Maj, ou au clavier ; les icônes choisies se déplacent ensemble et gardent leur place.
 * On peut les lâcher sur un dossier, la Corbeille, une fenêtre Fichiers ou la barre des tâches (épingler).
 */
import { $, $$, esc, h } from '../core/dom';
import { on } from '../core/bus';
import { dernier as dernierGeste } from '../core/historique';
import { fs, freeName, type Entry, type Path } from '../fs';
import { WALLS } from '../settings/state';
import { choisirFondEcran, courant, fondActuel } from '../settings/espaces';
import { apply } from '../settings/apply';
import { editer } from './espaces';
import { blurActive, curDesk, openApp, refreshApp } from '../wm/wm';
import { ask } from '../wm/dialog';
import { openFile } from '../apps/openFile';
import { fileIco } from '../apps/fileIcon';
import { confirmRemove, fsFail } from '../apps/remove';
import { proprietes } from '../apps/proprietes';
import { detacher, epingler, estFavori } from '../apps/files/favoris';
import { undo, undoCreate, undoLabel, undoRename } from '../apps/undo';
import { fromOutside, getDragged, importFiles, isCut, many, paste, pasteLabel, proposerDepot, put, take } from '../apps/files/echange';
import { memeNom, nomRefuse } from '../fs/texte';
import { estInstallee, existe, icoAppli, nomAppli, ouvrirAppli } from './applis';
import { menu, type MenuItem } from './contextmenu';
import { deskApps, deskPos, deskSize, isPinned, pin, pinItems, setDeskApps, setDeskPos, setDeskSize } from './epingles';
import { deplacer, placer, voisine, type Case } from './grille';
import { lasso, mesures } from './lasso';
import { G, tile } from '../core/glyphs';
import { errText, installSystem, isLive } from '../system/controls';
import { toast } from './toast';
import { libelle } from './raccourcis';

/** Taille des icônes, et de leurs cases dans la grille. */
const TAILLES = { p: { i: 34, w: 80, h: 84 }, m: { i: 46, w: 90, h: 102 }, g: { i: 64, w: 112, h: 126 } } as const;

/** Icône : « a:notes » (appli), « f:Mémo.txt » (fichier du dossier Bureau) ou « i » (installer). */
interface Icone { k: string; nom: string; html: string; e?: Entry; app?: string }
let icones: Icone[] = [], places = new Map<string, Case>(), sel = new Set<string>(), dernier: string | null = null, token = 0;
/** Mode essai (image ISO) : connu une fois pour toutes au premier affichage. */
let live: Promise<boolean> | null = null;

const T = () => TAILLES[deskSize()];
const dossier = (): Path => fs().special.desktop;
const chemin = (k: string): Path => [...dossier(), k.slice(2)];
const cases = (): [number, number] => { const b = $('#icons'), t = T(); return [Math.max(1, Math.floor(b.clientWidth / t.w)), Math.max(1, Math.floor(b.clientHeight / t.h))]; };
const elDe = (k: string): HTMLElement | undefined => $$('#icons .di').find(x => x.dataset.k === k);
const fichiers = (l: Iterable<string>): string[] => [...l].filter(k => k.startsWith('f:'));
/** Case sous un point de l'écran. */
const caseEn = (x: number, y: number): Case => { const r = $('#icons').getBoundingClientRect(), t = T(), [c, l] = cases(); return [Math.max(0, Math.min(c - 1, Math.floor((x - r.left) / t.w))), Math.max(0, Math.min(l - 1, Math.floor((y - r.top) / t.h)))]; };

export async function renderDesk(): Promise<void> {
  const t = ++token;
  live ??= isLive();
  const [files, essai]: [Entry[], boolean] = await Promise.all([fs().list(dossier()).catch(() => []), live]);
  if (t !== token) return;
  const s = T().i;
  icones = [
    ...(essai ? [{ k: 'i', nom: 'Installer Lumen OS', html: tile('#ff7a59', G.inst, s) }, { k: 't', nom: nomAppli('testpc'), html: icoAppli('testpc', s) }] : []),
    ...deskApps().filter(existe).map(a => ({ k: 'a:' + a, nom: nomAppli(a), html: icoAppli(a, s), app: a })),
    ...files.map(f => ({ k: 'f:' + f.name, nom: f.name, html: fileIco(f, s), e: f })),
  ];
  for (const k of [...sel]) if (!icones.some(i => i.k === k)) sel.delete(k);
  dessiner();
}

let vu = '';
/** Pose les icônes ; ne reconstruit rien si seules les places ont changé. */
function dessiner(): void {
  const box = $('#icons'), t = T(), [cols, lignes] = cases();
  places = placer(icones.map(i => i.k), deskPos(), cols, lignes);
  const html = icones.map(i => `<button class="di" data-k="${esc(i.k)}"${i.app ? ` data-app="${esc(i.app)}"` : i.e ? ` data-f="${esc(i.nom)}"${i.e.dir ? ' data-dir' : ''}` : i.k === 'i' ? ' data-install' : ''} title="${esc(i.nom)}">${i.html}<span>${esc(i.nom)}</span></button>`).join('');
  if (html !== vu) {
    const a = document.activeElement as HTMLElement | null, foc = a?.closest('#icons') ? a.dataset.k : undefined;
    vu = html; box.innerHTML = html;
    if (foc) elDe(foc)?.focus({ preventScroll: true });
  }
  for (const el of $$('.di', box)) {
    const [c, l] = places.get(el.dataset.k!)!;
    Object.assign(el.style, { transform: `translate(${c * t.w}px,${l * t.h}px)`, width: t.w - 4 + 'px', height: t.h - 4 + 'px' });
  }
  marquer();
}
function marquer(): void {
  $$('#icons .di').forEach(d => {
    const k = d.dataset.k!, o = sel.has(k);
    d.classList.toggle('on', o); d.setAttribute('aria-pressed', String(o));
    d.classList.toggle('cut', k.startsWith('f:') && isCut(chemin(k)));
  });
}
function choisir(l: Iterable<string>): void { sel = new Set(l); marquer(); }

const install = () => installSystem().then(() => toast('Installateur de Lumen OS', 'Il s’ouvre dans quelques secondes.', null), e => toast('Installation impossible', errText(e), 'error'));
function ouvrir(k: string): void {
  if (k === 'i') void install(); else if (k === 't') ouvrirAppli('testpc'); else if (k.startsWith('a:')) ouvrirAppli(k.slice(2)); else void openFile(chemin(k));
}
/** Entrée sur plusieurs icônes : toutes, avec une limite raisonnable. */
const ouvrirTout = () => [...sel].slice(0, 10).forEach(ouvrir);

/** Fichiers à la corbeille (avec confirmation) ; une appli est seulement retirée du bureau. */
function supprimer(): void {
  const f = fichiers(sel), a = [...sel].filter(k => k.startsWith('a:')).map(k => k.slice(2));
  if (a.length) {
    const avant = deskApps();
    setDeskApps(avant.filter(x => !a.includes(x))); const geste = dernierGeste('bureau')?.id;
    toast(a.length === 1 ? 'Icône retirée du bureau' : `${a.length} icônes retirées du bureau`, 'L’appli reste dans le menu Démarrer · cliquez pour annuler', null, () => void undo(geste));
  }
  if (f.length) confirmRemove(document.body, f.map(chemin), () => choisir([]));
}
/** Garde la place d'icônes nommées, à partir d'une case. */
function reserver(ks: string[], [c, l]: Case): void {
  const pos = { ...deskPos() }, [, lignes] = cases(), pris = new Set([...places].filter(([k]) => !ks.includes(k)).map(([, p]) => p.join()));
  let n = c * lignes + l;
  for (const k of ks) { while (pris.has([Math.floor(n / lignes), n % lignes].join())) n++; pos[k] = [Math.floor(n / lignes), n % lignes]; n++; }
  setDeskPos(pos);
}
function renommer(k = [...sel][0]): void {
  if (!k?.startsWith('f:')) return;
  const f = k.slice(2), p = chemin(k);
  ask(document.body, 'Nouveau nom', f, async v => {
    v = v.normalize('NFC');
    if (v === f) return;
    const r = nomRefuse(v); if (r) return toast('Nom non autorisé', r[0].toUpperCase() + r.slice(1), 'error');
    if (icones.some(i => i.e && i.nom !== f && memeNom(i.nom, v))) return toast('Nom déjà utilisé', v);
    const pos = { ...deskPos() }, ici = places.get(k)!;
    delete pos[k]; pos['f:' + v] = ici;
    try { setDeskPos(pos); sel = new Set(['f:' + v]); await fs().rename(p, v); undoRename(p, v); } catch (err) { fsFail('Renommage impossible', err); }
  });
}
async function creer(quoi: 'dossier' | 'texte', ou: Case): Promise<void> {
  const d = dossier();
  try {
    const n = quoi === 'dossier' ? await freeName(d, 'Nouveau dossier', '') : await freeName(d, 'Nouveau document', '.txt'), k = 'f:' + n;
    reserver([k], ou); sel = new Set([k]);
    if (quoi === 'dossier') await fs().mkdir([...d, n]); else await fs().writeText([...d, n], '');
    undoCreate([[...d, n]], 'création');
    await renderDesk(); renommer(k);
  } catch (err) { fsFail('Création impossible', err); }
}
async function coller(ou?: Case): Promise<void> {
  const made = await paste(dossier()); if (!made.length) return;
  const ks = made.map(p => 'f:' + p.at(-1)); if (ou) reserver(ks, ou);
  sel = new Set(ks); await renderDesk();
}
const viderCorbeille = async () => {
  const n = (await fs().bin.list().catch(() => [])).length;
  if (!n) return toast('La corbeille est vide', undefined, null);
  ask(document.body, `Vider la corbeille (${many(n)}) ? Cette action est irréversible.`, null, () => { fs().bin.empty().then(() => toast('Corbeille vidée', undefined, null), e => toast('Impossible de vider la corbeille', errText(e), 'error')); });
};

// ---------------------------------------------------------------- souris

/** Déplace les icônes choisies : ailleurs sur le bureau, dans un dossier, une fenêtre, la corbeille ou la barre. */
function glisser(e: PointerEvent, k: string): void {
  const sx = e.clientX, sy = e.clientY;
  let cx = sx, cy = sy, ctrl = e.ctrlKey, image: HTMLElement | null = null, img = 0, groupe: string[] = [], marque: Element | null = null, sous: Element | null = null;
  /** Ce qui se passerait si on lâchait ici. */
  const cible = (): { el: Element; faire: () => void } | null => {
    if (!sous) return null;
    const f = fichiers(groupe).map(chemin), apps = groupe.filter(x => x.startsWith('a:')).map(x => x.slice(2));
    const barre = sous.closest('#mid'); if (barre) return apps.length ? { el: barre, faire: () => { const b = sous!.closest<HTMLElement>('[data-app]'), l = $$('#apps [data-app]').map(x => x.dataset.app!).filter(isPinned); let i = b ? l.indexOf(b.dataset.app!) : -1; if (i < 0) i = l.length; apps.forEach((a, n) => pin(a, i + n)); } } : null;
    const di = sous.closest<HTMLElement>('#icons .di');
    if (di && !groupe.includes(di.dataset.k!) && f.length) {
      if ('dir' in di.dataset) return { el: di, faire: () => void put(f, chemin(di.dataset.k!), !ctrl).then(() => renderDesk()) };
      if (di.dataset.app === 'trash') return { el: di, faire: () => confirmRemove(document.body, f, () => choisir([])) };
    }
    const win = sous.closest('.win');
    if (win && f.length && proposerDepot(sous, f, ctrl, false)) return { el: win, faire: () => { proposerDepot(sous!, f, ctrl, true); } };
    return null;
  };
  const suivre = () => {
    img = 0; if (!image) return;
    image.style.transform = `translate(${cx - sx}px,${cy - sy}px)`;
    sous = document.elementFromPoint(cx, cy);
    const c = cible(), el = c && !c.el.classList.contains('win') ? c.el : null;
    if (el !== marque) { marque?.classList.remove('drop'); el?.classList.add('drop'); marque = el; }
  };
  const mv = (ev: PointerEvent) => {
    cx = ev.clientX; cy = ev.clientY; ctrl = ev.ctrlKey;
    if (!image) {
      if (Math.abs(cx - sx) + Math.abs(cy - sy) < 6) return;
      if (!sel.has(k)) choisir([k]);
      groupe = icones.map(i => i.k).filter(x => sel.has(x));
      // Une image des icônes suit la souris, par-dessus les fenêtres et la barre.
      image = h('div', 'di-image'); image.id = 'glisse';
      const r0 = $('#desk').getBoundingClientRect();
      for (const x of groupe) { const el = elDe(x)!, r = el.getBoundingClientRect(), c = el.cloneNode(true) as HTMLElement; Object.assign(c.style, { transform: '', left: r.left - r0.left + 'px', top: r.top - r0.top + 'px' }); c.removeAttribute('data-k'); image.append(c); el.classList.add('bouge'); }
      document.body.append(image); document.body.classList.add('glisse');
    }
    if (!img) img = requestAnimationFrame(suivre);
  };
  const fin = () => {
    removeEventListener('pointermove', mv); removeEventListener('pointerup', up); removeEventListener('pointercancel', fin); removeEventListener('keydown', echap, true);
    cancelAnimationFrame(img); marque?.classList.remove('drop');
    image?.remove(); image = null; document.body.classList.remove('glisse');
    $$('#icons .bouge').forEach(x => x.classList.remove('bouge'));
    $$('.win .drop').forEach(x => x.classList.remove('drop'));
  };
  const echap = (ev: KeyboardEvent) => { if (ev.key === 'Escape' && image) { ev.preventDefault(); ev.stopPropagation(); fin(); } };
  const up = (ev: PointerEvent) => {
    if (!image) { fin(); return; }
    cx = ev.clientX; cy = ev.clientY; ctrl = ev.ctrlKey; suivre();
    const c = cible(), bureau = !!sous?.closest('#desk') && !sous.closest('.win');
    fin();
    const avaler = (x: Event) => { x.stopPropagation(); x.preventDefault(); };
    addEventListener('click', avaler, { capture: true, once: true }); setTimeout(() => removeEventListener('click', avaler, true));
    if (c) { c.faire(); return; }
    if (!bureau) return;
    const t = T(), [cols, lignes] = cases();
    places = deplacer(places, groupe, Math.round((cx - sx) / t.w), Math.round((cy - sy) / t.h), cols, lignes);
    // Toutes les places sont gardées : les autres icônes ne bougent plus quand on en ajoute une.
    setDeskPos({ ...deskPos(), ...Object.fromEntries(places) }, 'Icônes du bureau déplacées'); dessiner();
  };
  addEventListener('pointermove', mv); addEventListener('pointerup', up); addEventListener('pointercancel', fin); addEventListener('keydown', echap, true);
}

// ---------------------------------------------------------------- clavier

let frappe = '', frappeT = 0;
/** Touche tapée alors qu'aucune fenêtre n'a le clavier. */
export function deskKey(e: KeyboardEvent): void {
  const t = e.target as Element, k = e.key, mod = e.ctrlKey || e.metaKey, c = k.toLowerCase();
  if (e.altKey && k === 'Enter' && fichiers(sel).length) { e.preventDefault(); void proprietes(document.body, fichiers(sel).map(chemin)); return; }
  if (e.altKey || (t !== document.body && !t.closest?.('#icons'))) return;
  if (/^Arrow/.test(k) && !mod) {
    const n = (dernier && places.has(dernier) ? voisine(places, dernier, k) : null) ?? (dernier && places.has(dernier) ? dernier : icones[0]?.k); if (!n) return;
    choisir(e.shiftKey ? [...sel, n] : [n]); dernier = n; elDe(n)?.focus();
  }
  else if (k === 'Enter' && sel.size) ouvrirTout();
  else if (k === 'Delete' && sel.size) supprimer();
  else if (k === 'F2') renommer();
  else if (k === 'F5') void renderDesk();
  else if (k === 'Escape') choisir([]);
  else if (mod && c === 'a') choisir(icones.map(i => i.k));
  else if (mod && (c === 'c' || c === 'x') && fichiers(sel).length) take(fichiers(sel).map(chemin), c === 'x');
  else if (mod && c === 'v') void coller();
  else if (mod && c === 'z') void undo();
  // Premières lettres d'un nom : l'icône est choisie.
  else if (k.length === 1 && k !== ' ' && !mod) {
    clearTimeout(frappeT); frappe += c; frappeT = window.setTimeout(() => { frappe = ''; }, 700);
    const i = icones.find(x => x.nom.toLowerCase().startsWith(frappe)); if (!i) return;
    choisir([i.k]); dernier = i.k; elDe(i.k)?.focus();
  } else return;
  e.preventDefault();
}

function clicDroit(e: MouseEvent): void {
  const t = e.target as Element;
  if (t.closest('.win')) return;
  e.preventDefault();
  const d = t.closest<HTMLElement>('.di'), k = d?.dataset.k, u = undoLabel();
  if (k) {
    if (!sel.has(k)) choisir([k]);
    dernier = k;
    const n = sel.size, f = fichiers(sel), app = k.startsWith('a:') ? k.slice(2) : '';
    const it: MenuItem[] = [[n > 1 ? `Ouvrir (${n})` : 'Ouvrir', ouvrirTout, { k: 'Entrée' }]];
    if (app === 'trash' && n === 1) it.push(['Vider la corbeille', () => void viderCorbeille(), { rouge: true }]);
    it.push('-');
    if (f.length) it.push(['Couper', () => take(f.map(chemin), true), { k: 'Ctrl + X' }], ['Copier', () => take(f.map(chemin), false), { k: 'Ctrl + C' }], '-');
    if (n === 1 && f.length) { const p = chemin(k); it.push(['Renommer', () => renommer(k), { k: 'F2' }]); if ('dir' in d!.dataset) it.push(estFavori(p) ? ['Retirer des favoris de Fichiers', () => detacher(p)] : ['Épingler dans les favoris de Fichiers', () => epingler([p])]); }
    if (app && n === 1) it.push(...pinItems(app));
    else if (f.length < n) it.push(['Retirer les applis du bureau', () => { sel = new Set([...sel].filter(x => x.startsWith('a:'))); supprimer(); }]);
    if (f.length) it.push(['Supprimer', () => { sel = new Set(f); supprimer(); }, { k: 'Suppr', rouge: true }], '-', ...(f.length === 1 ? [['Versions précédentes…', () => openApp('versions', chemin(f[0]))] as MenuItem] : []), ['Propriétés', () => void proprietes(document.body, f.map(chemin)), { k: 'Alt + Entrée' }]);
    return menu(e.clientX, e.clientY, it);
  }
  const ou = caseEn(e.clientX, e.clientY), colle = pasteLabel(), taille = deskSize();
  menu(e.clientX, e.clientY, [
    ...(colle ? [[colle, () => void coller(ou), { k: 'Ctrl + V' }] as MenuItem] : []),
    ...(u ? [[`Annuler : ${u}`, () => void undo(), { k: 'Ctrl + Z' }] as MenuItem] : []),
    '-',
    ['Nouveau dossier', () => void creer('dossier', ou)],
    ['Nouveau fichier texte', () => void creer('texte', ou)],
    '-',
    ['Grandes icônes', () => setDeskSize('g'), { on: taille === 'g' }],
    ['Icônes moyennes', () => setDeskSize('m'), { on: taille === 'm' }],
    ['Petites icônes', () => setDeskSize('p'), { on: taille === 'p' }],
    ['Ranger les icônes', () => { setDeskPos({}, 'Icônes du bureau rangées'); dessiner(); }],
    '-',
    ['Fond d’écran suivant', () => { choisirFondEcran((fondActuel() + 1) % WALLS.length); apply(); refreshApp('settings'); }],
    [courant() ? `Modifier l’espace « ${courant()!.nom} »…` : 'Nouvel espace…', () => void editer(courant() ? curDesk() : null)],
    ['Personnaliser', () => openApp('settings', 'apparence')],
    ['Ouvrir le terminal', () => openApp('term'), { k: libelle('term') }]
  ]);
}

export function initDesktop(): void {
  const desk = $('#desk'), icons = $('#icons');
  desk.addEventListener('pointerdown', e => {
    const t = e.target as Element; if (t.closest('.win')) return;
    // Le bureau prend le clavier : Suppr ou Ctrl + C ne doivent plus agir dans la fenêtre d'avant.
    blurActive();
    const k = t.closest<HTMLElement>('.di')?.dataset.k, ajout = e.ctrlKey || e.metaKey;
    if (e.button !== 0) return;
    if (k) {
      if (ajout) choisir(sel.has(k) ? [...sel].filter(x => x !== k) : [...sel, k]);
      else if (e.shiftKey && dernier) {
        const a = places.get(dernier) ?? places.get(k)!, b = places.get(k)!;
        choisir([...places].filter(([, p]) => p[0] >= Math.min(a[0], b[0]) && p[0] <= Math.max(a[0], b[0]) && p[1] >= Math.min(a[1], b[1]) && p[1] <= Math.max(a[1], b[1])).map(([x]) => x));
        return;
      } else if (!sel.has(k)) choisir([k]);
      dernier = k; glisser(e, k);
      return;
    }
    (document.activeElement as HTMLElement | null)?.blur();
    let base: string[] = [];
    if (!ajout && !e.shiftKey) choisir([]);
    lasso(desk, e, { viser: () => mesures(desk, $$('.di', icons)), debut: a => { base = a ? [...sel] : []; }, choisir: l => choisir([...base, ...l.map(x => x.dataset.k!)]) });
  });
  // Clic simple sur une icône d'une sélection multiple : elle seule reste choisie.
  icons.addEventListener('click', e => { const k = (e.target as Element).closest<HTMLElement>('.di')?.dataset.k; if (k && !e.ctrlKey && !e.metaKey && !e.shiftKey) choisir([k]); });
  icons.addEventListener('dblclick', e => { const k = (e.target as Element).closest<HTMLElement>('.di')?.dataset.k; if (k) ouvrir(k); });
  icons.addEventListener('focusin', () => blurActive());
  desk.addEventListener('contextmenu', clicDroit);

  // Éléments glissés depuis Fichiers, ou depuis l'ordinateur sur le site.
  const but = (e: DragEvent): [HTMLElement | null, Path] | null => {
    const t = e.target as Element; if (t.closest('.win') || !(getDragged() || fromOutside(e))) return null;
    const di = t.closest<HTMLElement>('.di[data-dir]');
    return di ? [di, chemin(di.dataset.k!)] : [null, dossier()];
  };
  const survol = (el: Element | null) => $$('.drop', icons).forEach(x => x !== el && x.classList.remove('drop'));
  desk.addEventListener('dragover', e => {
    const b = but(e); survol(b?.[0] ?? null); if (!b) return;
    e.preventDefault(); b[0]?.classList.add('drop');
    e.dataTransfer!.dropEffect = e.ctrlKey || !getDragged() ? 'copy' : 'move';
  });
  desk.addEventListener('dragleave', () => survol(null));
  desk.addEventListener('drop', async e => {
    const b = but(e); survol(null); if (!b) return;
    e.preventDefault();
    const src = getDragged(), ou = caseEn(e.clientX, e.clientY);
    if (src && (e.target as Element).closest<HTMLElement>('.di')?.dataset.app === 'trash') return confirmRemove(document.body, src);
    const made = src ? await put(src, b[1], !e.ctrlKey) : await importFiles([...e.dataTransfer!.files], b[1]);
    if (!b[0] && made.length) { const ks = made.map(p => 'f:' + p.at(-1)); reserver(ks, ou); sel = new Set(ks); }
    void renderDesk();
  });
  on('fs:changed', renderDesk);
  on('epingles', renderDesk);
  on('applis', () => { if (deskApps().some(estInstallee)) void renderDesk(); });
  on('clip', marquer);
  let r = 0;
  addEventListener('resize', () => { cancelAnimationFrame(r); r = requestAnimationFrame(dessiner); });
}
