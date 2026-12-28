/** Grands dossiers : seuls les éléments proches de ce qu'on voit existent dans la page. Deux cales gardent la place des autres,
 *  pour que la barre de défilement reste juste. Un petit dossier est posé en entier, comme n'importe quelle liste. */
import { $, $$ } from '../../core/dom';
import { touche, type Boite } from '../../shell/lasso';
import { accorder, type Piece } from './accorder';
import { rangees } from './rangees';

/** Au-delà de ce nombre d'éléments, seuls les visibles sont créés. */
export const GRAND = 200;
/** Hauteur préparée au-dessus et au-dessous de la partie visible, et ce qu'il doit en rester pour ne rien refaire (px). */
const MARGE = 600, RESTE = 300;

/** Élément gardé en place à l'écran : sa distance (px) au haut de la zone. */
export interface Ancre { cle: string; ecart: number }
export interface Contenu {
  cles: string[];
  /** Change avec le dossier ou l'affichage : les hauteurs connues ne valent plus. */
  genre: string;
  liste: boolean;
  /** Ligne d'en-tête de la liste. */
  tete?: Piece;
  piece: (i: number) => Piece;
  /** Seule pièce d'une liste vide. */
  vide: Piece;
}
export interface Visibles {
  /** Montre ce contenu. `ou` : élément à garder en place, ou hauteur de défilement ; sinon, ce qu'on regarde reste en place. */
  poser(c: Contenu, ou?: Ancre | number): void;
  /** Premier élément visible et sa place ; null en haut de la liste. */
  ancre(): Ancre | null;
  /** Élément numéro `i`, créé et amené à l'écran s'il n'y était pas. */
  voir(i: number): HTMLElement | undefined;
  /** Numéro de l'élément qui avait le clavier avant de sortir de la page, sinon -1. */
  clavier(): number;
  colonnes(): number;
  /** Pour un grand dossier : numéros des éléments que touche un rectangle, à l'écran ou non. */
  touches: ((b: Boite) => number[]) | null;
  stop(): void;
}

/** `neufs` reçoit les éléments créés (null : tout est neuf). Tant que `fige()` est vrai, aucun élément n'est retiré par le défilement. */
export function visibles(grid: HTMLElement, neufs: (l: HTMLElement[] | null) => void, fige: () => boolean): Visibles {
  const pose = accorder(grid), px = (s: string) => parseFloat(s) || 0;
  let c: Contenu = { cles: [], genre: '', liste: false, piece: () => null!, vide: null! };
  let grand = false, R = rangees(0, 1), mesure = false, cols = 1, largeur = 0;
  /** Largeur des colonnes, marge de gauche, espace entre deux éléments, place de la première rangée. */
  let col = 0, gauche = 0, trou = 0, base = 0;
  /** Écart entre la place réelle des rangées et leur place calculée : corriger le défilement pendant un geste le ferait sauter, il est rattrapé au repos. */
  let decal = 0, repos = 0;
  /** Rangées présentes : de `a` (comprise) à `b` (non comprise). */
  let a = 0, b = 0, perdu: string | null = null, garde: (Ancre & { y: number }) | null = null;

  const place = (r: number) => base + decal + R.haut(r), rangee = (y: number) => R.a(y - base - decal);
  const numero = (el: Element | null): number => (el instanceof HTMLElement && el.dataset.n !== undefined && grid.contains(el) ? c.cles.indexOf(el.dataset.n) : -1);

  /** Relève les colonnes et les marges ; les hauteurs connues sont oubliées si la largeur a changé. */
  const cadre = () => {
    // Fenêtre d'un autre bureau : rien n'est mesurable, ce sera refait quand elle reviendra.
    if (!grid.clientWidth) return;
    const s = getComputedStyle(grid), l = grid.clientWidth, pistes = c.liste ? [] : s.gridTemplateColumns.split(' ').map(px);
    trou = c.liste ? 0 : px(s.rowGap); gauche = px(s.paddingLeft);
    cols = Math.max(1, pistes.length); col = c.liste ? l - 2 * gauche : pistes[0] ?? 0;
    const t = c.liste ? $('.fhead', grid) : null;
    base = px(s.paddingTop) + (t ? px(getComputedStyle(t).height) : 0);
    const n = Math.ceil(c.cles.length / cols);
    if (l !== largeur || n !== R.n) { largeur = l; R = rangees(n, R.estimation); mesure = false; }
  };
  /** Hauteur réelle des rangées présentes, espace compris. Les valeurs calculées du style ignorent les animations de la fenêtre et gardent les fractions. */
  const mesurer = () => {
    if (!grid.clientWidth || b <= a) return;
    let l: number[];
    if (c.liste) { const f = $('.fi', grid); l = Array<number>(b - a).fill(px(getComputedStyle(f).height)); }
    else l = getComputedStyle(grid).gridTemplateRows.split(' ').map(px).slice(a ? 1 : 0).slice(0, b - a).map(x => x + trou);
    if (l.length !== b - a || l.some(x => x <= trou)) return;
    R.noter(a, l);
    // Une seule estimation par affichage : la barre de défilement ne bouge pas à chaque rangée découverte.
    if (!mesure) { mesure = true; R.estimation = l.reduce((x, y) => x + y) / l.length; }
  };
  const cales = () => {
    const h = $('.cale[data-c=h]', grid), d = $('.cale[data-c=b]', grid);
    if (h) h.style.height = `${R.haut(a) + decal - trou}px`;
    if (d) d.style.height = `${R.haut(R.n) - R.haut(b) - trou}px`;
  };
  /** Rattrape l'écart accumulé, sans rien bouger à l'écran. */
  const solder = () => { if (!decal) return; const d = decal; decal = 0; cales(); grid.scrollTop -= d; };
  const cale = (q: string): Piece => ({ cle: `/cale-${q}`, marque: '', html: () => `<i class="cale" data-c="${q}" aria-hidden="true"></i>` });
  const remplir = () => {
    const l: Piece[] = c.tete ? [c.tete] : [], f = numero(document.activeElement);
    if (a) l.push(cale('h'));
    for (let i = a * cols; i < Math.min(c.cles.length, b * cols); i++) l.push(c.piece(i));
    if (b < R.n) l.push(cale('b'));
    // L'élément qui a le clavier sort de la page : la grille le garde pour lui.
    if (f >= 0 && (f < a * cols || f >= b * cols)) { const k = c.cles[f]; grid.focus({ preventScroll: true }); perdu = k; }
    neufs(pose(l));
    if (perdu !== null && document.activeElement === grid) { const el = trouver(perdu); if (el) { perdu = null; el.focus({ preventScroll: true }); } }
  };
  const trouver = (k: string) => $$('.fi', grid).find(x => x.dataset.n === k);

  /** Crée les rangées visibles. `vise` : élément à montrer à cette distance du haut ; sinon, d'après le défilement. */
  const placer = (vise: { i: number; ecart: number } | null, force = false) => {
    if (vise) decal = 0;
    // Les hauteurs réelles peuvent montrer d'autres rangées que prévu : quelques passes suffisent.
    for (let t = 0; t < 4; t++) {
      const y = vise ? Math.max(0, place(Math.floor(vise.i / cols)) - vise.ecart) : grid.scrollTop, hv = grid.clientHeight || 600, v = rangee(y);
      let na = rangee(y - MARGE), nb = Math.min(R.n, rangee(y + hv + MARGE) + 1);
      if (fige() && !force) { na = Math.min(na, a); nb = Math.max(nb, b); }
      if (t && na >= a && nb <= b) break;
      a = na; b = nb;
      const avant = R.haut(v), n = R.n, l = largeur;
      remplir(); cales();
      // La barre de défilement vient d'apparaître : les colonnes ont pu changer.
      if (grid.clientWidth && grid.clientWidth !== l) { cadre(); if (R.n !== n) { a = b = 0; decal = 0; force = true; continue; } }
      mesurer();
      if (!vise) decal -= R.haut(v) - avant;
      cales();
      if (vise) grid.scrollTop = place(Math.floor(vise.i / cols)) - vise.ecart;
      else if (!a || R.haut(a) + decal < trou) solder();
    }
  };
  const ancre = (): Ancre | null => {
    const y = grid.scrollTop;
    if (y <= 1 || !c.cles.length) return null;
    if (!grand) { const el = $$('.fi', grid).find(x => x.offsetTop + x.offsetHeight > y); return el ? { cle: el.dataset.n!, ecart: el.offsetTop - y } : null; }
    // Rien n'a défilé depuis : le même élément, sinon la liste dériverait à chaque changement de largeur.
    if (garde && Math.abs(garde.y - y) < 1.5) return garde;
    // Sous l'en-tête de la liste, rien n'est visible.
    const r = rangee(y + (c.liste ? base : 0));
    return { cle: c.cles[Math.min(c.cles.length - 1, r * cols)], ecart: place(r) - y };
  };
  const vers = (x: Ancre | null, i = x ? c.cles.indexOf(x.cle) : -1) => (i < 0 ? null : { i, ecart: x!.ecart });

  const defile = () => {
    if (!grand || !grid.clientHeight) return;
    const y = grid.scrollTop, hv = grid.clientHeight;
    if ((a && y - RESTE < place(a)) || (b < R.n && y + hv + RESTE > place(b))) placer(null);
    clearTimeout(repos);
    if (decal) { const fin = () => { if (fige() || $('.lasso', grid)) repos = window.setTimeout(fin, 200); else solder(); }; repos = window.setTimeout(fin, 200); }
  };
  grid.addEventListener('scroll', defile, { passive: true });
  const oublier = () => { perdu = null; };
  grid.addEventListener('pointerdown', oublier); grid.addEventListener('focusin', oublier); grid.addEventListener('focusout', oublier);
  const ro = new ResizeObserver(() => {
    if (!grand || !grid.clientWidth) return;
    if (grid.clientWidth === largeur) return defile();
    const x = ancre(); cadre(); placer(vers(x), true);
    garde = x && { ...x, y: grid.scrollTop };
  });
  ro.observe(grid);

  const o: Visibles = {
    ancre, colonnes: () => { if (!grand) cadre(); return cols; }, touches: null,
    clavier: () => (document.activeElement === grid && perdu !== null ? c.cles.indexOf(perdu) : -1),
    poser(n, ou) {
      const top = grid.scrollTop, neuf = n.genre !== c.genre, etait = grand, x = typeof ou === 'object' ? ou : ou === undefined && !neuf ? ancre() : null;
      const cles = c.cles;
      c = n; grand = n.cles.length > GRAND; garde = null;
      grid.classList.toggle('grand', grand);
      if (!grand) {
        o.touches = null;
        const l = n.cles.map((_, i) => n.piece(i));
        if (!l.length) l.push(n.vide); else if (n.tete) l.unshift(n.tete);
        const e = pose(l), tout = e.length === l.length;
        // Tout est neuf : le défilement est à remettre. Sinon, le navigateur garde en place ce qu'on regarde.
        if (tout) grid.scrollTop = top;
        if (typeof ou === 'number') grid.scrollTop = ou;
        else if (ou) { const el = trouver(ou.cle); if (el) grid.scrollTop = el.offsetTop - ou.ecart; }
        return neufs(tout ? null : e);
      }
      if (neuf || !etait) { R = rangees(0, n.liste ? 32 : 100); decal = 0; a = b = 0; }
      cadre();
      // L'en-tête compte dans la place des rangées : le poser d'abord.
      if (n.liste && !$('.fhead', grid)) { b = Math.min(R.n, 1); remplir(); cadre(); }
      let v = vers(x);
      // L'élément regardé n'est plus là : le suivant prend sa place.
      if (x && !v) { const la = new Map(n.cles.map((k, i) => [k, i])), s = cles.slice(cles.indexOf(x.cle)).find(k => la.has(k)); if (s !== undefined) v = { i: la.get(s)!, ecart: x.ecart }; }
      if (!v) { const y = typeof ou === 'number' ? ou : top, r = rangee(y); if (y > 1) v = { i: Math.min(n.cles.length - 1, r * cols), ecart: place(r) - y }; }
      placer(v, neuf);
      if (!v) grid.scrollTop = 0;
      o.touches = q => {
        const l: number[] = [];
        for (let r = rangee(q.t); r < R.n && place(r) < q.b; r++) for (let k = 0; k < cols; k++) {
          const i = r * cols + k, g = gauche + k * (col + trou);
          if (i < c.cles.length && touche(q, { l: g, t: place(r), r: g + col, b: place(r + 1) - trou })) l.push(i);
        }
        return l;
      };
    },
    voir(i) {
      const k = c.cles[i]; if (k === undefined) return;
      const r = Math.floor(i / cols);
      if (grand && (r < a || r >= b)) placer({ i, ecart: r < a ? base : grid.clientHeight - (R.haut(r + 1) - R.haut(r)) }, true);
      return trouver(k);
    },
    stop() { ro.disconnect(); clearTimeout(repos); }
  };
  return o;
}
