/**
 * Émojis (Ctrl + Alt + J) : recherche en français, récents, et insertion là où l'on écrivait, dans Lumen comme dans
 * une autre appli de la session. La liste n'est chargée qu'à la première ouverture.
 */
import './emojis.css';
import { $, $$, esc, h } from '../core/dom';
import { store } from '../core/store';
import { plier } from '../fs/texte';
import { closePanels } from './panelBase';
import { champ, closeClipboard, insert, passer } from './clipboard';
import { toast } from './toast';

interface Emoji { e: string; nom: string; q: string }
let L: [string, Emoji[]][] | null = null;
const lire = async (): Promise<[string, Emoji[]][]> => (L ??= ((await import('./emojis.json')).default as unknown as [string, string[]][]).map(([g, l]) => [g, l.map(x => { const [e, nom, mots = ''] = x.split('|'); return { e, nom, q: plier(`${nom} ${mots}`) }; })]));

/** Émojis qui portent tous les mots demandés, les plus proches d'abord. */
export function chercher(l: Emoji[], q: string): Emoji[] {
  const m = plier(q).split(/\s+/).filter(Boolean); if (!m.length) return [];
  // Le mot dans le nom passe avant le mot dans les mots-clés : « fusée » donne 🚀 avant l'astronaute.
  const rang = (x: Emoji) => { const n = ' ' + plier(x.nom); return m.every(w => n.includes(' ' + w)) ? 0 : m.every(w => (' ' + x.q).includes(' ' + w)) ? 1 : 2; };
  return l.filter(x => m.every(w => x.q.includes(w))).map(x => [rang(x), x] as const).sort((a, b) => a[0] - b[0]).map(x => x[1]);
}
export const recents = (avant: string[], e: string): string[] => [e, ...avant.filter(x => x !== e)].slice(0, 27);

let el: HTMLElement | null = null, ext = 0;
export function closeEmojis(): void { el?.remove(); el = null; }

const cases = (l: { e: string; nom: string }[]) => `<div class="em-g">${l.map(x => `<button data-e="${esc(x.e)}" title="${esc(x.nom)}" aria-label="${esc(x.nom)}">${x.e}</button>`).join('')}</div>`;
function dessiner(q = ''): void {
  if (!el || !L) return;
  const tous = L.flatMap(([, l]) => l), box = $('.em-l', el);
  if (q.trim()) { const r = chercher(tous, q).slice(0, 180); box.innerHTML = r.length ? cases(r) : '<p>Aucun émoji trouvé.</p>'; box.scrollTop = 0; return; }
  const rec = store.get<string[]>('emojis', []), noms = new Map(tous.map(x => [x.e, x]));
  const g: [string, { e: string; nom: string }[]][] = [...(rec.length ? [['Récents', rec.map(e => noms.get(e)).filter(x => !!x)] as [string, Emoji[]]] : []), ...L];
  box.innerHTML = g.map(([n, l], i) => `<h4 id="em${i}">${n}</h4>${cases(l)}`).join('');
  $('.em-n', el).innerHTML = g.map(([n, l], i) => `<button data-g="${i}" title="${n}" aria-label="${n}">${n === 'Récents' ? '<svg viewBox="0 0 24 24"><circle cx="12" cy="12" r="8.5"/><path d="M12 7v5l3.2 2"/></svg>' : l[0].e}</button>`).join('');
}

async function choisir(e: string, garder: boolean): Promise<void> {
  store.set('emojis', recents(store.get<string[]>('emojis', []), e));
  passer(e);
  if (ext) {
    const id = ext; closeEmojis();
    const { invoke } = await import('@tauri-apps/api/core');
    invoke('coller_dans', { texte: e, id }).catch(err => toast('Émoji copié', `Collez-le avec Ctrl + V. (${String(err)})`));
    return;
  }
  const t = champ();
  if (!garder) closeEmojis();
  void navigator.clipboard?.writeText(e).catch(() => { /* presse-papiers indisponible */ });
  if (t) { insert(e); if (garder) $<HTMLInputElement>('input', el!)?.focus(); } else toast('Émoji copié', 'Collez-le avec Ctrl + V.', null);
}

/** `id` : fenêtre d'une autre appli où écrire (session Lumen OS). */
export async function openEmojis(id = 0): Promise<void> {
  closePanels(); closeClipboard();
  if (el) return;
  ext = id;
  el = h('div', '', '<header><input type="search" placeholder="Chercher un émoji" aria-label="Chercher un émoji" autocomplete="off" spellcheck="false"></header><nav class="em-n" aria-label="Catégories"></nav><div class="em-l"></div><footer>Maj + clic : en choisir plusieurs</footer>');
  el.id = 'emo'; el.setAttribute('role', 'dialog'); el.setAttribute('aria-label', 'Émojis');
  document.body.append(el);
  const q = $<HTMLInputElement>('input', el); q.focus();
  el.addEventListener('input', () => dessiner(q.value));
  el.addEventListener('click', e => {
    const b = (e.target as Element).closest<HTMLElement>('button'); if (!b) return;
    if (b.dataset.e) void choisir(b.dataset.e, e.shiftKey);
    else if (b.dataset.g) { if (q.value) { q.value = ''; dessiner(); } $('#em' + b.dataset.g, el!).scrollIntoView(); }
  });
  el.addEventListener('keydown', e => {
    const t = e.target as HTMLElement, b = $$<HTMLElement>('.em-l button', el!), i = b.indexOf(t);
    if (e.key === 'Escape') { e.preventDefault(); e.stopPropagation(); closeEmojis(); champ()?.focus(); return; }
    if (e.key === 'Enter' && t === q) { e.preventDefault(); if (q.value.trim()) b[0]?.click(); return; }
    if (t === q && e.key !== 'ArrowDown') { e.stopPropagation(); return; }
    if (!/^Arrow/.test(e.key) || !b.length) return;
    e.preventDefault();
    if (t === q) { b[0].focus(); return; }
    // Rangées inégales d'un groupe à l'autre : la case du dessus ou du dessous est cherchée à l'écran.
    if (e.key === 'ArrowLeft' || e.key === 'ArrowRight') { b[i + (e.key === 'ArrowLeft' ? -1 : 1)]?.focus(); return; }
    const haut = e.key === 'ArrowUp', r = t.getBoundingClientRect(), l = haut ? b.slice(0, i).reverse() : b.slice(i + 1);
    const n = l.find(x => { const s = x.getBoundingClientRect(); return (haut ? s.top < r.top - 4 : s.top > r.top + 4) && s.left <= r.left + 4; });
    if (n) n.focus(); else if (haut) q.focus();
  });
  try { await lire(); dessiner(q.value); } catch { closeEmojis(); toast('Émojis indisponibles', 'La liste n’a pas pu être chargée.', 'error'); }
}
export function toggleEmojis(id = 0): void { if (el) closeEmojis(); else void openEmojis(id); }
export function initEmojis(): void { document.addEventListener('pointerdown', e => { if (el && !el.contains(e.target as Node)) closeEmojis(); }, true); }
