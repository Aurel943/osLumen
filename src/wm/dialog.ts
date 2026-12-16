import { $, h } from '../core/dom';
import { clean } from '../fs/tree';

/**
 * Boîte de dialogue intégrée (pas d'alert/prompt) posée sur host.
 * Avec val (texte), demande une saisie nettoyée par clean() ; sans val, simple confirmation.
 * onCancel est appelé si l'on choisit Annuler.
 */
export function ask(host: HTMLElement, msg: string, val: string | null, cb: (v: string) => void, onCancel?: () => void): void {
  const o = h('div', 'dlg', `<form><p></p>${val != null ? '<input aria-label="Valeur">' : ''}<div><button type="button" class="ghost">Annuler</button><button class="pri">OK</button></div></form>`);
  $('p', o).textContent = msg;
  const inp = $<HTMLInputElement>('input', o); if (inp) inp.value = val!;
  if (host === document.body) o.style.cssText = 'position:fixed;z-index:9500';
  host.append(o); setTimeout(() => { (inp || $('.pri', o)).focus(); inp && inp.select(); }, 20);
  $('.ghost', o).onclick = () => { o.remove(); onCancel && onCancel(); };
  $('form', o).onsubmit = e => {
    e.preventDefault();
    const v = inp ? clean(inp.value) : '';
    if (inp && !v) return;
    o.remove(); cb(v);
  };
}
