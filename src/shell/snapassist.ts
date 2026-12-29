/** Après l'ancrage d'une fenêtre sur un côté, les autres fenêtres ouvertes sont proposées pour remplir la place restante. */
import { $, esc, h } from '../core/dom';
import { on } from '../core/bus';
import { W, deskWins, isMin, restore, snapTo } from '../wm/wm';
import { poserApercu } from '../wm/apercu';
import { zoneRect, type Zone } from '../wm/snap';
import { TOPS, extAction, extSnap, onDeskExt } from '../system/extwin';
import { extIco } from './applis';

/** Zone qui complète celle qui vient d'être remplie. */
export const COMPLEMENT: Partial<Record<Zone, Zone>> = { l: 'r', r: 'l', l2: 'r1', r1: 'l2', l1: 'r2', r2: 'l1' };
let el: HTMLElement | null = null;

export function closeAssist(): void { el?.remove(); el = null; }

function proposer(id: string, z: Zone): void {
  closeAssist();
  const but = COMPLEMENT[z]; if (!but) return;
  // Déjà deux fenêtres côte à côte : rien à proposer.
  if (deskWins().some(w => w.id !== id && w.snap === but && !isMin(w))) return;
  const ws = deskWins().filter(w => w.id !== id).sort((a, b) => +b.el.style.zIndex - +a.el.style.zIndex), xs = TOPS.filter(w => onDeskExt(w));
  if (!ws.length && !xs.length) return;
  const d = $('#desk').getBoundingClientRect(), R = zoneRect(but, d.width, d.height);
  el = h('div', '', `<div class="as-l">${ws.map(w => `<button data-w="${w.id}"><span class="as-t">${esc($('.tt', w.el).textContent)}</span></button>`).join('')}${xs.map(w => `<button data-x="${w.id}"><span class="as-i">${extIco(w, 40)}</span><span class="as-t">${esc(w.title)}</span></button>`).join('')}</div>`);
  el.id = 'assist'; el.setAttribute('role', 'dialog'); el.setAttribute('aria-label', 'Compléter l’écran avec une autre fenêtre');
  Object.assign(el.style, { left: d.x + R.x + 'px', top: d.y + R.y + 'px', width: R.w + 'px', height: R.h + 'px' });
  document.body.append(el);
  const lw = Math.min(230, R.w - 70);
  ws.forEach(w => { const b = $(`[data-w="${w.id}"]`, el!), t = h('span', 'as-i'); b.prepend(t); poserApercu(t, w, lw, 150); });
  el.onclick = e => {
    const b = (e.target as Element).closest<HTMLElement>('button'); closeAssist();
    if (!b) return;
    const w = W[b.dataset.w ?? ''], x = TOPS.find(v => v.id === +(b.dataset.x ?? 0));
    if (w) { restore(w); snapTo(w, but); } else if (x) { extSnap(x, but); extAction(x, 'activate'); }
  };
}

export function initAssist(): void {
  // Après le mouvement de la fenêtre, pour ne pas le ralentir.
  on('wm:snapped', (id, z) => { closeAssist(); setTimeout(() => { if (W[id]?.snap === z) proposer(id, z); }, 190); });
  document.addEventListener('pointerdown', e => { if (el && !(e.target as Element).closest('#assist')) closeAssist(); }, true);
  // On continue à travailler au clavier : la proposition s'efface.
  document.addEventListener('keydown', e => { if (el && !e.ctrlKey && !e.altKey && !['Escape', 'Tab', 'Enter', ' ', 'Shift'].includes(e.key)) closeAssist(); }, true);
  addEventListener('resize', closeAssist);
  on('desk', closeAssist);
}
