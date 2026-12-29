import { $, $$, esc } from '../core/dom';

export interface MenuOpt {
  /** Raccourci clavier rappelé à droite. */
  k?: string;
  /** Grisé : montré, mais pas utilisable ici. */
  off?: boolean;
  /** Choix en cours (coche). */
  on?: boolean;
  /** Action qui efface : en rouge. */
  rouge?: boolean;
  /** Icône (HTML sûr, venu de Lumen). */
  ic?: string;
}
export type MenuItem = [string, () => void, MenuOpt?] | '-';

/** Élément qui avait le clavier avant l'ouverture. */
let avant: HTMLElement | null = null;

/** Retire les séparateurs en trop (au début, à la fin, doublés). */
export const ranger = (items: MenuItem[]): MenuItem[] =>
  items.filter((it, i, l) => it !== '-' || (i > 0 && l[i - 1] !== '-' && l.slice(i + 1).some(x => x !== '-')));

/** Ferme le menu ; `rendre` : le clavier revient où il était. */
export function closeMenu(rendre = false): void {
  const m = $('#ctx'); if (m.hidden) return;
  m.hidden = true;
  if (rendre && avant?.isConnected) avant.focus({ preventScroll: true });
  avant = null;
}

/** Ouvre le menu contextuel en (x, y), gardé dans l'écran. '-' ajoute un séparateur. Flèches, Entrée, Échap et première lettre au clavier. `dessus` : y est le bas du menu. */
export function menu(x: number, y: number, items: MenuItem[], dessus = false): void {
  const m = $('#ctx'), l = ranger(items);
  if (m.hidden) avant = document.activeElement as HTMLElement | null;
  m.innerHTML = l.map((it, i) => it === '-' ? '<hr>'
    : `<button data-i="${i}" role="menuitem" tabindex="-1"${it[2]?.off ? ' disabled' : ''}${it[2]?.rouge ? ' class="rouge"' : ''}>${it[2]?.on !== undefined ? `<i>${it[2].on ? '✓' : ''}</i>` : ''}${it[2]?.ic ?? ''}<span>${esc(it[0])}</span>${it[2]?.k ? `<kbd>${esc(it[2].k)}</kbd>` : ''}</button>`).join('');
  m.hidden = false; m.tabIndex = -1;
  // Mesuré au coin de l'écran : près du bord droit, il se tasserait.
  m.style.left = m.style.top = '0px';
  const w = m.offsetWidth, t = m.offsetHeight;
  if (dessus) y -= t;
  m.style.left = Math.max(6, x + w > innerWidth - 6 ? Math.min(x - w, innerWidth - w - 6) : x) + 'px';
  m.style.top = Math.max(6, y + t > innerHeight - 6 ? Math.min(y, innerHeight - t - 6) : y) + 'px';
  m.scrollTop = 0;
  m.focus({ preventScroll: true });
  m.onclick = e => {
    const b = (e.target as Element).closest<HTMLButtonElement>('button'); if (!b || b.disabled) return;
    closeMenu(true); (l[+b.dataset.i!] as [string, () => void])[1]();
  };
  m.onpointermove = e => { const b = (e.target as Element).closest<HTMLElement>('button:not(:disabled)'); if (b && b !== document.activeElement) b.focus({ preventScroll: true }); };
  m.oncontextmenu = e => e.preventDefault();
}

/** Clavier dans le menu ouvert : pris avant tout le reste. */
function touche(e: KeyboardEvent): void {
  const m = $('#ctx'); if (m.hidden) return;
  const l = $$<HTMLElement>('button:not(:disabled)', m), i = l.indexOf(document.activeElement as HTMLElement), k = e.key;
  if (k === 'Shift' || k === 'Control' || k === 'Alt') return;
  if (e.ctrlKey || e.altKey || e.metaKey) { closeMenu(true); return; }
  const aller = (n: number) => l[(n + l.length) % l.length]?.focus();
  if (k === 'ArrowDown') aller(i + 1);
  else if (k === 'ArrowUp') aller(i < 0 ? l.length - 1 : i - 1);
  else if (k === 'Home') aller(0);
  else if (k === 'End') aller(l.length - 1);
  else if (k === 'Escape' || k === 'Tab') closeMenu(true);
  else if (k === 'Enter' || k === ' ') { if (i >= 0) l[i].click(); }
  else if (k.length === 1) {
    const c = k.toLowerCase(), n = l.findIndex((_, j) => l[(i + 1 + j) % l.length].querySelector('span')!.textContent!.toLowerCase().startsWith(c));
    if (n >= 0) aller(i + 1 + n);
  } else return;
  e.preventDefault(); e.stopPropagation();
}

export function initMenu(): void {
  addEventListener('keydown', touche, true);
  addEventListener('resize', () => closeMenu());
}
