import './ttt.css';
import { $, $$ } from '../../core/dom';
import { store } from '../../core/store';
import type { Win } from '../../wm/wm';

type P = 'X' | 'O';
const L = [[0, 1, 2], [3, 4, 5], [6, 7, 8], [0, 3, 6], [1, 4, 7], [2, 5, 8], [0, 4, 8], [2, 4, 6]];

/** Morpion contre l'ordinateur (gagne si possible, sinon bloque, sinon centre ou coin). Score persistant. */
export function initTTT(w: Win): void {
  w.body.innerHTML = `<div class="t3"><p class="st"></p><div class="g3">${'<button></button>'.repeat(9)}</div><p class="sc"></p><button class="pri" data-a="re">Rejouer</button></div>`;
  const cells = $$<HTMLButtonElement>('.g3 button', w.body), st = $('.st', w.body), scEl = $('.sc', w.body);
  const pts = store.get('ttt', { X: 0, O: 0, N: 0 });
  let b: (P | null)[] = [], over = false, line: number[] | undefined;
  const win = (p: P) => L.find(l => l.every(i => b[i] === p));
  const draw = (msg: string) => {
    cells.forEach((c, i) => {
      c.textContent = b[i] || '';
      c.className = (b[i] ? 'p' + b[i] : '') + (line && line.includes(i) ? ' w' : '');
      c.disabled = !!b[i] || over;
      c.setAttribute('aria-label', 'Case ' + (i + 1) + (b[i] ? ' : ' + b[i] : ''));
    });
    st.textContent = msg; scEl.textContent = `Vous ${pts.X} · Ordinateur ${pts.O} · Nuls ${pts.N}`;
  };
  const reset = () => { b = Array(9).fill(null); over = false; line = undefined; draw('À vous de jouer (X)'); };
  const fin = (k: 'X' | 'O' | 'N', msg: string) => { over = true; pts[k]++; store.set('ttt', pts); draw(msg); };
  const ai = () => {
    const free = b.map((v, i) => v ? -1 : i).filter(i => i >= 0);
    const find = (p: P) => { for (const i of free) { b[i] = p; const ok = win(p); b[i] = null; if (ok) return i; } return -1; };
    let m = find('O'); if (m < 0) m = find('X'); if (m < 0 && !b[4]) m = 4;
    if (m < 0) { const cs = free.filter(i => [0, 2, 6, 8].includes(i)); const pool = cs.length && Math.random() < .7 ? cs : free; m = pool[Math.floor(Math.random() * pool.length)]; }
    b[m] = 'O';
  };
  $('.g3', w.body).onclick = e => {
    const c = (e.target as Element).closest<HTMLButtonElement>('button'); if (!c || over) return;
    const i = cells.indexOf(c); if (b[i]) return;
    b[i] = 'X';
    if ((line = win('X'))) return fin('X', 'Gagné !');
    if (b.every(Boolean)) return fin('N', 'Match nul');
    ai();
    if ((line = win('O'))) return fin('O', 'L’ordinateur gagne');
    if (b.every(Boolean)) return fin('N', 'Match nul');
    draw('À vous de jouer (X)');
  };
  $('[data-a=re]', w.body).onclick = reset; reset();
}
