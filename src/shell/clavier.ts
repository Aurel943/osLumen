/**
 * Clavier à l'écran (Ctrl + Alt + K) : écrit là où l'on écrivait, dans Lumen comme dans les autres applis (session,
 * frappe.rs). Aussi sur l'écran de verrouillage : utile avec un écran tactile. Rien de ce qu'on tape n'est gardé.
 */
import './clavier.css';
import { $$, esc, h } from '../core/dom';
import { inTauri } from '../core/env';
import { S, saveS } from '../settings/state';
import { isSession } from '../system/controls';
import { echelle, ecranPrincipal } from '../system/extwin';
import { getRegion } from '../system/region';
import { refreshApp } from '../wm/wm';
import { rangees } from './touches';

let el: HTMLElement | null = null, session = false, sym = false, dispo = 'fr:', haut = false, champ: HTMLElement | null = null;
/** Touches tenues pour la prochaine frappe ; « verr » : majuscules jusqu'à nouvel ordre. */
const tenues = new Set<string>();
const MODS: [string, string][] = [['ctrl', 'Ctrl'], ['alt', 'Alt']];

const saisissable = (e: Element | null): HTMLElement | null => (e instanceof HTMLElement && e.matches('textarea,[contenteditable=""],[contenteditable=true],input:not([type=checkbox]):not([type=radio]):not([type=range]):not([type=button]):not([type=submit]):not([type=file])') && !e.closest('#kbdx') ? e : null);
async function call(cmd: string, args: Record<string, unknown>): Promise<void> { const { invoke } = await import('@tauri-apps/api/core'); await invoke(cmd, args); }

/** Hors de la session : écrit dans le champ de la page. */
function ici(t: string, touche: boolean): void {
  const c = saisissable(document.activeElement) ?? (champ?.isConnected ? champ : null); if (!c) return;
  if (document.activeElement !== c) c.focus();
  if (!touche) { document.execCommand('insertText', false, t); return; }
  // Les raccourcis et formulaires de Lumen voient une vraie touche ; sinon son effet habituel.
  if (!c.dispatchEvent(new KeyboardEvent('keydown', { key: t, bubbles: true, cancelable: true }))) return;
  if (t === 'Backspace') document.execCommand('delete');
  else if (t === 'Enter') { if (c instanceof HTMLInputElement) c.form?.requestSubmit(); else document.execCommand('insertText', false, '\n'); }
  else if (/^Arrow(Left|Right)$/.test(t) && (c instanceof HTMLInputElement || c instanceof HTMLTextAreaElement) && c.selectionStart !== null) { const p = Math.max(0, c.selectionStart + (t === 'ArrowLeft' ? -1 : 1)); c.setSelectionRange(p, p); }
}
/** Une frappe après l'autre, dans l'ordre. */
let file = Promise.resolve();
function frapper(t: string, touche: boolean): void {
  const mods = [...tenues].filter(m => m === 'ctrl' || m === 'alt');
  if (session) file = file.then(() => call(touche ? 'clavier_touche' : 'clavier_texte', touche ? { touche: t, mods } : { texte: t, mods })).catch(() => { /* fenêtre fermée entre-temps */ });
  else if (!mods.length) ici(t, touche);
  tenues.delete('ctrl'); tenues.delete('alt'); if (!tenues.has('verr')) tenues.delete('maj');
  marquer();
}
const maj = () => tenues.has('maj') || tenues.has('verr');
function marquer(): void {
  if (!el) return;
  $$('[data-t]', el).forEach(b => { const t = b.dataset.t!; b.textContent = maj() && t !== 'ß' ? t.toLocaleUpperCase('fr') : t; });
  $$('[data-mod]', el).forEach(b => b.setAttribute('aria-pressed', String(tenues.has(b.dataset.mod!) || (b.dataset.mod === 'maj' && tenues.has('verr')))));
  el.classList.toggle('verr', tenues.has('verr'));
}
function dessiner(): void {
  if (!el) return;
  const r = rangees(dispo, sym), k = (c: string, l: string, at: string, t = l) => `<button tabindex="-1" class="${c}" ${at} aria-label="${t}">${l}</button>`;
  el.innerHTML = r.map((l, i) => `<div>${i === r.length - 1 ? k('l', '⇧', 'data-mod="maj"', 'Majuscule (deux fois : verrouillée)') : ''}${l.map(c => `<button tabindex="-1" data-t="${esc(c)}">${esc(c)}</button>`).join('')}${i === 0 ? k('l', '⌫', 'data-k="Backspace"', 'Effacer') : i === r.length - 2 ? k('l', '⏎', 'data-k="Enter"', 'Entrée') : ''}</div>`).join('')
    + `<div>${k('l', sym ? 'abc' : '#€?', 'data-sym', sym ? 'Lettres' : 'Symboles')}${session ? MODS.map(([m, n]) => k('l', n, `data-mod="${m}"`)).join('') : ''}${k('l', 'Tab', 'data-k="Tab"')}${k('esp', '', 'data-e', 'Espace')}${k('', '←', 'data-k="ArrowLeft"', 'Gauche')}${session ? k('', '↑', 'data-k="ArrowUp"', 'Haut') + k('', '↓', 'data-k="ArrowDown"', 'Bas') : ''}${k('', '→', 'data-k="ArrowRight"', 'Droite')}${k('l', haut ? '⤓' : '⤒', 'data-haut', haut ? 'Mettre en bas de l’écran' : 'Mettre en haut de l’écran')}${k('l', '✕', 'data-x', 'Fermer le clavier')}</div>`;
  el.classList.toggle('haut', haut);
  marquer(); requestAnimationFrame(zone);
}
/** Dit au système où est le clavier : un clic dedans laisse le clavier à l'autre appli. */
function zone(): void {
  if (!session) return;
  const r = el?.getBoundingClientRect(), k = echelle(), e = ecranPrincipal();
  void call('clavier_zone', { zone: r ? [r.x * k + e.x, r.y * k + e.y, r.width * k, r.height * k].map(Math.round) : null });
}
/** Le champ où l'on écrit ne reste pas caché sous le clavier. */
function degager(): void {
  if (!el || !champ?.isConnected) return;
  const r = champ.getBoundingClientRect(), k = el.offsetHeight + 60;
  if (!r.height || r.height > innerHeight / 2) return;
  const cache = haut ? r.top < k : r.bottom > innerHeight - k, libre = haut ? r.bottom < innerHeight - k : r.top > k;
  if (cache && libre) { haut = !haut; dessiner(); }
}
let repete = 0;
const lacher = () => { clearTimeout(repete); clearInterval(repete); };
function appui(b: HTMLElement): void {
  const d = b.dataset;
  if (d.t) frapper(b.textContent!, false); else if (d.k) frapper(d.k, true); else if ('e' in d) frapper(' ', false);
  else if (d.mod === 'maj') { if (tenues.has('verr')) { tenues.delete('verr'); tenues.delete('maj'); } else if (tenues.has('maj')) tenues.add('verr'); else tenues.add('maj'); marquer(); }
  else if (d.mod) { if (!tenues.delete(d.mod)) tenues.add(d.mod); marquer(); }
  else if ('sym' in d) { sym = !sym; dessiner(); } else if ('haut' in d) { haut = !haut; dessiner(); } else if ('x' in d) setClavier(false);
}
async function ouvrir(): Promise<void> {
  if (el) return;
  champ = saisissable(document.activeElement) ?? champ;
  el = h('div'); el.id = 'kbdx'; el.setAttribute('role', 'group'); el.setAttribute('aria-label', 'Clavier à l’écran');
  const p = el;
  // Le champ où l'on écrit garde le clavier.
  p.onmousedown = e => e.preventDefault();
  p.onpointerdown = e => {
    e.preventDefault(); e.stopPropagation(); lacher();
    const b = (e.target as Element).closest<HTMLElement>('button'); if (!b) return;
    appui(b);
    if (b.dataset.t || b.dataset.k || 'e' in b.dataset) repete = window.setTimeout(() => { repete = window.setInterval(() => appui(b), 55); }, 450);
  };
  p.onpointerup = p.onpointerleave = p.onpointercancel = lacher;
  document.body.append(p); addEventListener('resize', zone);
  session = inTauri() && await isSession(); dispo = S.kbd || (await getRegion().then(r => r && `${r.layout}:${r.variant}`)) || 'fr:';
  dessiner(); degager();
}
function fermer(): void { lacher(); el?.remove(); el = null; tenues.clear(); removeEventListener('resize', zone); zone(); }
export function setClavier(v: boolean): void { S.clavierEcran = v; saveS(); if (v) void ouvrir(); else fermer(); refreshApp('settings'); }
export const toggleClavier = (): void => setClavier(!el);
export function initClavier(): void {
  document.addEventListener('focusin', e => { const c = saisissable(e.target as Element); if (c) { champ = c; degager(); } });
  if (S.clavierEcran) void ouvrir();
}
