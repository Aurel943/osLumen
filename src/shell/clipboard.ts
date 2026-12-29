/**
 * Historique du presse-papiers (Ctrl + Alt + V) : les derniers textes copiés ou coupés dans Lumen OS et, dans la
 * session installée, dans les autres applis (événement « presse »).
 * Un clic remet le texte dans le presse-papiers et le colle là où l'on écrivait. Rien n'est gardé des champs
 * de mot de passe ; réglage dans Paramètres › Système, effaçable à tout moment.
 */
import './clipboard.css';
import { esc, h } from '../core/dom';
import { on } from '../core/bus';
import { store } from '../core/store';
import { S } from '../settings/state';
import { presseSuivie } from '../system/presse';
import { closePanels } from './panelBase';
import { toast } from './toast';

export const MAX_ITEMS = 25;
export const MAX_LEN = 20_000;
const KEY = 'clip';

let items: string[] | null = null;
let el: HTMLElement | null = null;
/** Dernier champ où l'on écrivait, pour y coller. */
let target: HTMLInputElement | HTMLTextAreaElement | HTMLElement | null = null;

const load = (): string[] => (items ??= (v => (Array.isArray(v) ? v.filter(x => typeof x === 'string') : []))(store.get<string[]>(KEY, [])));
const save = (): void => { store.set(KEY, load()); };
export const clipItems = (): readonly string[] => load();

/** Ajoute un texte en tête (sans doublon). Ignoré s'il est vide, trop long, ou si l'historique est désactivé. */
export function remember(text: string): void {
  if (!S.clipHist || !text.trim() || text.length > MAX_LEN) return;
  const l = load(), i = l.indexOf(text);
  if (i >= 0) l.splice(i, 1);
  l.unshift(text);
  if (l.length > MAX_ITEMS) l.length = MAX_ITEMS;
  save(); render();
}
/** Texte que Lumen pose lui-même dans le presse-papiers sans qu'il soit à garder (émoji). */
let passager = '';
export const passer = (text: string): void => { passager = text; };
export function forget(i: number): void { load().splice(i, 1); save(); render(); }
export function clearClipboard(): void { items = []; save(); render(); }

/** Texte sélectionné au moment d'un « copier » ou « couper » ; null dans un champ de mot de passe. */
export function selectedText(t: EventTarget | null): string | null {
  const f = t as HTMLInputElement | null;
  if (f && (f.tagName === 'INPUT' || f.tagName === 'TEXTAREA')) {
    if (f.tagName === 'INPUT' && f.type === 'password') return null;
    try { return f.value.slice(f.selectionStart ?? 0, f.selectionEnd ?? 0); } catch { return null; }
  }
  return getSelection()?.toString() ?? '';
}

const editable = (x: Element | null): x is HTMLElement =>
  !!x && ((x.tagName === 'TEXTAREA') || (x.tagName === 'INPUT' && !['password', 'checkbox', 'radio', 'range', 'button', 'submit', 'file', 'color'].includes((x as HTMLInputElement).type)) || (x as HTMLElement).isContentEditable);

/** Colle le texte dans le champ visé, comme une frappe (annulable avec Ctrl + Z). */
export function insert(text: string): void {
  const t = target;
  if (!t || !t.isConnected) return;
  t.focus();
  if (!document.execCommand?.('insertText', false, text) && 'setRangeText' in t) {
    t.setRangeText(text, t.selectionStart ?? t.value.length, t.selectionEnd ?? t.value.length, 'end');
    t.dispatchEvent(new Event('input', { bubbles: true }));
  }
}

/** Champ où l'on écrivait, s'il existe encore. */
export const champ = (): HTMLElement | null => (target?.isConnected ? target : null);

const preview = (s: string) => esc(s.length > 300 ? s.slice(0, 300) + '…' : s);

function render(): void {
  if (!el) return;
  const l = load();
  el.innerHTML = `<header><b>Presse-papiers</b>${l.length && S.clipHist ? '<button data-clear>Tout effacer</button>' : ''}</header>
  <div class="cl-list" role="listbox" aria-label="Textes copiés">${!S.clipHist
    ? '<p class="cl-empty">L’historique du presse-papiers est désactivé (Paramètres › Système).</p>'
    : l.length
      ? l.map((s, i) => `<div class="cl-it"><button class="cl-txt" role="option" data-i="${i}" title="Coller ce texte">${preview(s)}</button><button class="cl-rm" data-rm="${i}" aria-label="Retirer de l’historique">×</button></div>`).join('')
      : '<p class="cl-empty">Copiez du texte (Ctrl + C) : il apparaîtra ici, prêt à être recollé.</p>'}</div>`;
}

export function closeClipboard(): void { el?.remove(); el = null; }

/** `id` : fenêtre d'une autre appli où coller (session Lumen OS). */
export function openClipboard(id = 0): void {
  if (el) return;
  closePanels();
  el = h('div', '', ''); el.id = 'clipp';
  document.body.append(el);
  render();
  el.addEventListener('click', e => {
    const b = (e.target as Element).closest<HTMLElement>('button'); if (!b) return;
    if ('clear' in b.dataset) { clearClipboard(); return; }
    if (b.dataset.rm !== undefined) { forget(+b.dataset.rm); return; }
    if (b.dataset.i !== undefined) {
      const text = load()[+b.dataset.i];
      closeClipboard();
      if (id) {
        void import('@tauri-apps/api/core').then(({ invoke }) => invoke('coller_dans', { texte: text, id })).catch(err => toast('Collage impossible', String(err), 'error'));
        remember(text);
        return;
      }
      navigator.clipboard?.writeText(text).catch(() => { /* presse-papiers du système indisponible */ });
      insert(text);
      remember(text);
    }
  });
  el.addEventListener('keydown', e => {
    if (e.key === 'Escape') { e.stopPropagation(); closeClipboard(); target?.focus(); return; }
    if (e.key === 'ArrowDown' || e.key === 'ArrowUp') {
      e.preventDefault();
      const all = [...el!.querySelectorAll<HTMLElement>('.cl-txt')], i = all.indexOf(document.activeElement as HTMLElement);
      all[Math.max(0, Math.min(all.length - 1, i + (e.key === 'ArrowDown' ? 1 : -1)))]?.focus();
    }
  }, true);
  el.querySelector<HTMLElement>('.cl-txt')?.focus();
}

export function toggleClipboard(id = 0): void { if (el) closeClipboard(); else openClipboard(id); }

export function initClipboard(): void {
  const grab = (e: Event) => { if (presseSuivie()) return; const t = selectedText(e.target); if (t) remember(t); };
  document.addEventListener('copy', grab, true);
  document.addEventListener('cut', grab, true);
  on('presse', p => { if (p.genre === 'texte' && p.texte !== passager) remember(p.texte); passager = ''; });
  document.addEventListener('focusin', e => { const t = e.target as Element; if (editable(t) && !t.closest('#clipp,#emo,#kbdx')) target = t; });
  document.addEventListener('pointerdown', e => { if (el && !(e.target as Element).closest('#clipp')) closeClipboard(); }, true);
}
