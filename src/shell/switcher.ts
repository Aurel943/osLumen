import { $, esc, h } from '../core/dom';
import { W, deskWins, getActive, ico, isMin, restore, type Win } from '../wm/wm';
import { TOPS, extAction, extHere, onDeskExt, ordre, type ExtWin } from '../system/extwin';
import { extIco } from './taskbar';

/**
 * Sélecteur de fenêtres : Alt + Q (ou Alt + Tab quand le système le laisse passer),
 * Maj pour revenir en arrière ; on relâche Alt pour choisir.
 */
interface Choix { win?: Win; ext?: ExtWin; titre: string; icone: string; min: boolean; ordre: number }
let box: HTMLElement | null = null, order: Choix[] = [], idx = 0;

/** Fenêtres de la plus récente à la plus ancienne (les réduites à la fin), autres applis comprises. */
const stack = (): Choix[] => [
  ...deskWins().map((w): Choix => ({ win: w, titre: $('.tt', w.el).textContent || '', icone: ico(w.app, 40), min: isMin(w), ordre: extHere() ? ordre(w.id) : +w.el.style.zIndex })),
  ...TOPS.filter(w => onDeskExt(w)).map((w): Choix => ({ ext: w, titre: w.title, icone: w.label ? ico('web', 40) : extIco(w, 40), min: w.hidden, ordre: ordre(w.id) })),
].sort((a, b) => (+a.min - +b.min) || (b.ordre - a.ordre));

function render(): void {
  if (!box) return;
  box.innerHTML = `<div class="sw-list" role="listbox" aria-label="Fenêtres ouvertes">${order.map((w, i) => `<button class="sw-it ${i === idx ? 'on' : ''}" data-i="${i}" role="option" aria-selected="${i === idx}">${w.icone}<span>${esc(w.titre)}</span>${w.min ? '<small>Réduite</small>' : ''}</button>`).join('')}</div>`;
  box.querySelector<HTMLElement>('.sw-it.on')?.scrollIntoView({ block: 'nearest', inline: 'nearest' });
  box.setAttribute('aria-label', order[idx]?.titre ?? '');
}

export const switcherOpen = (): boolean => !!box;

export function step(back: boolean): void {
  if (!box) {
    order = stack();
    if (!order.length) return;
    // Rien au premier plan (tout est réduit) : la première est déjà un changement.
    const un = order[0], enCours = un.win ? un.win === getActive() : TOPS.some(w => w.active && w.id === un.ext!.id);
    idx = back ? order.length - 1 : Math.min(enCours ? 1 : 0, order.length - 1);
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
  const { win: w, ext } = order[idx] ?? {};
  cancel();
  if (ext) { extAction(ext, 'activate'); return; }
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
    if (!deskWins().length) return false;
    e.preventDefault(); step(e.shiftKey); return true;
  }
  return false;
}

export function initSwitcher(): void {
  addEventListener('keyup', e => { if (e.key === 'Alt' && box) commit(); });
  // Dans la session Lumen OS, le système tient le clavier pendant Alt + Tab et dit quand Alt est relâchée.
  addEventListener('blur', () => { if (box && !extHere()) commit(); });
}
