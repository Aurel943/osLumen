import './calc.css';
import { $ } from '../../core/dom';
import type { Win } from '../../wm/wm';
import { Calculator } from './engine';

const K = ['C', '±', '%', '÷', '7', '8', '9', '×', '4', '5', '6', '−', '1', '2', '3', '+', '⌫', '0', ',', '='];
const KEYMAP: Record<string, string> = { '/': '÷', '*': '×', '-': '−', '+': '+', Enter: '=', '=': '=', Escape: 'C', Backspace: '⌫', ',': ',', '.': ',', '%': '%' };

export function initCalc(w: Win): void {
  w.body.innerHTML = `<div class="calc"><div class="cdisp"><small></small><b>0</b></div><div class="ckeys">${K.map(k => `<button class="${'÷×−+'.includes(k) || 'C±%⌫'.includes(k) ? 'op' : ''} ${k === '=' ? 'eq' : ''}" data-k="${k}">${k}</button>`).join('')}</div></div>`;
  const c = new Calculator(), ex = $('small', w.body), out = $('b', w.body);
  const press = (k: string) => { c.press(k); out.textContent = c.main; ex.textContent = c.expr; };
  $('.ckeys', w.body).onclick = e => { const b = (e.target as Element).closest<HTMLElement>('[data-k]'); if (b) press(b.dataset.k!); };
  w.onkey = e => { const k = /^\d$/.test(e.key) ? e.key : KEYMAP[e.key]; if (k) { e.preventDefault(); press(k); } };
  out.textContent = c.main; ex.textContent = c.expr;
}
