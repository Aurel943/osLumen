import { $, esc } from '../core/dom';

export type MenuItem = [string, () => void] | '-';

/** Ouvre le menu contextuel en (x, y), gardé dans l'écran. '-' ajoute un séparateur. */
export function menu(x: number, y: number, items: MenuItem[]): void {
  const m = $('#ctx');
  m.innerHTML = items.map((it, i) => it === '-' ? '<hr>' : `<button data-i="${i}" role="menuitem">${esc(it[0])}</button>`).join('');
  m.hidden = false;
  m.style.left = Math.min(x, innerWidth - m.offsetWidth - 6) + 'px';
  m.style.top = Math.max(6, Math.min(y, innerHeight - m.offsetHeight - 6)) + 'px';
  m.onclick = e => {
    const b = (e.target as Element).closest<HTMLElement>('button'); if (!b) return;
    m.hidden = true; (items[+b.dataset.i!] as [string, () => void])[1]();
  };
}
