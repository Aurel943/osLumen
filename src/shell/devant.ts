/**
 * Session Lumen OS : la fenêtre de Lumen est le bureau, sous les autres applis. Quand un menu, une notification ou
 * une fenêtre de Lumen doit être vu par-dessus une autre appli, on envoie au système les zones à montrer ; Rust
 * fait alors passer la fenêtre devant, percée partout où une autre appli reste visible (xwin_cmd.rs).
 */
import { $, $$ } from '../core/dom';
import { on } from '../core/bus';
import { TOPS, onDeskExt, ordre } from '../system/extwin';
import { barreMasquee } from './masquer';
import { deskWins, isMin } from '../wm/wm';

interface Zone { x: number; y: number; w: number; h: number; rayon: number; /** Fenêtres des autres applis qui passent devant. */ sous: number[] }

/** Jamais devant : le bureau lui-même, et les voiles qui ne couvrent que Lumen. */
const HORS = new Set(['desk', 'bar', 'bord', 'dim', 'night', 'lock', 'toasts', 'print']);

function zones(): Zone[] {
  const out: Zone[] = [];
  const add = (e: HTMLElement, sous: number[] = []) => {
    const r = e.getBoundingClientRect(); if (r.width < 1 || r.height < 1) return;
    out.push({ x: r.x, y: r.y, w: r.width, h: r.height, rayon: parseFloat(getComputedStyle(e).borderTopLeftRadius) || 0, sous });
  };
  const vues = TOPS.filter(w => !w.hidden && onDeskExt(w));
  // Barre des tâches : toujours visible, sauf derrière une vidéo ou un jeu en plein écran.
  // Masquée, il n'en reste que le bord sensible.
  const b = $('#bar'), pleins = vues.filter(w => w.full).map(w => w.id);
  // Sa place finale : pendant qu'elle glisse, sa position mesurée serait hors de l'écran.
  if (barreMasquee()) add($('#bord'), pleins); else out.push({ x: b.offsetLeft, y: b.offsetTop, w: b.offsetWidth, h: b.offsetHeight, rayon: 0, sous: pleins });
  for (const w of deskWins()) {
    if (isMin(w)) continue;
    const r = $('#wins').getBoundingClientRect(), e = w.el, o = ordre(w.id);
    // Position voulue plutôt que mesurée : l'animation d'ouverture part d'une taille réduite. Sauf pendant un glisser, fait par transformation.
    const d = e.classList.contains('drag') ? e.getBoundingClientRect() : { x: r.x + e.offsetLeft, y: r.y + e.offsetTop };
    out.push({ x: d.x, y: d.y, w: e.offsetWidth, h: e.offsetHeight, rayon: w.max ? 0 : 10, sous: vues.filter(v => ordre(v.id) > o).map(v => v.id) });
  }
  const s = $('#snap'); if (!s.hidden) add(s);
  $$('#toasts > *').forEach(t => add(t));
  for (const e of Array.from(document.body.children) as HTMLElement[]) {
    if (HORS.has(e.id) || e.hidden || e.tagName === 'SCRIPT') continue;
    const st = getComputedStyle(e);
    if (st.display === 'none' || st.visibility === 'hidden' || +st.opacity === 0) continue;
    add(e);
  }
  return out;
}

let sig = '', attente = 0;
async function envoyer(): Promise<void> {
  attente = 0;
  const z = zones(), s = JSON.stringify([z, innerWidth, $('#lock').className]);
  if (s === sig) return;
  sig = s;
  const { invoke } = await import('@tauri-apps/api/core');
  invoke('lumen_devant', { zones: z, largeur: innerWidth }).catch(() => { sig = ''; });
}
/** Refait le calcul à la prochaine image ; appels groupés. */
export function recomposer(): void { if (!attente) attente = requestAnimationFrame(() => void envoyer()); }

export function initDevant(): void {
  const attr = { attributes: true, attributeFilter: ['style', 'class', 'hidden'] };
  const tailles = new ResizeObserver(recomposer);
  const suivre = (e: Element) => { mo.observe(e, attr); tailles.observe(e); };
  const mo = new MutationObserver(l => {
    for (const m of l) m.addedNodes.forEach(n => { if (n instanceof Element) suivre(n); });
    recomposer();
  });
  for (const p of [document.body, $('#wins'), $('#toasts')]) { mo.observe(p, { childList: true }); Array.from(p.children).forEach(suivre); }
  suivre($('#snap'));
  (['wm:change', 'ext:change', 'desk'] as const).forEach(e => on(e, recomposer));
  ['animationend', 'transitionend'].forEach(e => document.addEventListener(e, recomposer, true));
  addEventListener('resize', recomposer);
  recomposer();
}
