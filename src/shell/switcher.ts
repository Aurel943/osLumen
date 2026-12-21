import { $, esc, h } from '../core/dom';
import { W, ico, isMin, restore, type Win } from '../wm/wm';

/**
 * Sélecteur de fenêtres : Alt + Q (ou Alt + Tab quand le système le laisse passer),
 * Maj pour revenir en arrière ; on relâche Alt pour choisir.
 */
let box: HTMLElement | null = null, order: Win[] = [], idx = 0;

const titleOf = (w: Win): string => $('.tt', w.el).textContent || '';
/** Fenêtres de la plus récente à la plus ancienne (les réduites à la fin). */
const stack = (): Win[] => Object.values(W).sort((a, b) => (+isMin(a) - +isMin(b)) || (+b.el.style.zIndex - +a.el.style.zIndex));

function render(): void {
  if (!box) return;
  box.innerHTML = `<div class="sw-list" role="listbox" aria-label="Fenêtres ouvertes">${order.map((w, i) => `<button class="sw-it ${i === idx ? 'on' : ''}" data-i="${i}" role="option" aria-selected="${i === idx}">${ico(w.app, 40)}<span>${esc(titleOf(w))}</span>${isMin(w) ? '<small>Réduite</small>' : ''}</button>`).join('')}</div>`;
  box.querySelector<HTMLElement>('.sw-it.on')?.scrollIntoView({ block: 'nearest', inline: 'nearest' });
  box.setAttribute('aria-label', order[idx] ? titleOf(order[idx]) : '');
}

export const switcherOpen = (): boolean => !!box;

export function step(back: boolean): void {
  if (!box) {
    order = stack();
    if (!order.length) return;
    idx = back ? order.length - 1 : Math.min(1, order.length - 1);
    box = h('div', 'switcher');
    box.setAttribute('role', 'dialog');
    box.onclick = e => { const b = (e.target as Element).closest<HTMLElement>('[data-i]'); if (b) { idx = +b.dataset.i!; commit(); } };
    document.body.append(box);
  } else idx = (idx + (back ? -1 : 1) + order.length) % order.length;
  render();
}

export function cancel(): void { box?.remove(); box = null; order = []; }

export function commit(): void {
  if (!box) return;
  const w = order[idx];
  cancel();
  if (w && W[w.id]) { restore(w); w.body.querySelector<HTMLElement>('textarea,input,[tabindex="0"],button')?.focus({ preventScroll: true }); }
}

/** Touches pendant que le sélecteur est ouvert, ou qui l'ouvrent. Renvoie vrai si la touche est prise. */
export function switcherKey(e: KeyboardEvent): boolean {
  const k = e.key;
  if (box) {
    if (k === 'Tab' || (e.altKey && k.toLowerCase() === 'q')) { e.preventDefault(); step(e.shiftKey); return true; }
    if (k === 'ArrowRight' || k === 'ArrowLeft') { e.preventDefault(); step(k === 'ArrowLeft'); return true; }
    if (k === 'Escape') { e.preventDefault(); cancel(); return true; }
    if (k === 'Enter') { e.preventDefault(); commit(); return true; }
    return k === 'Alt' || k === 'Shift';
  }
  if (e.altKey && !e.ctrlKey && !e.metaKey && !e.getModifierState?.('AltGraph') && (k === 'Tab' || k.toLowerCase() === 'q')) {
    if (!Object.keys(W).length) return false;
    e.preventDefault(); step(e.shiftKey); return true;
  }
  return false;
}

export function initSwitcher(): void {
  addEventListener('keyup', e => { if (e.key === 'Alt' && box) commit(); });
  addEventListener('blur', () => { if (box) commit(); });
}
