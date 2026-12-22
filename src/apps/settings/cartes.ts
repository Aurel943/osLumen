/** Petites briques des cartes de Paramètres. */
import { esc } from '../../core/dom';

export const sub = (t: string): string => `<br><small class="mut">${t}</small>`;
/** Carte : titre, explication, commande. `mots` : autres mots trouvés par la recherche. */
export const card = (label: string, text: string, control = '', mots = ''): string =>
  `<div class="card"${mots ? ` data-w="${esc(mots)}"` : ''}><span>${label}${text ? sub(text) : ''}</span>${control}</div>`;
export const toggle = (k: string, on: boolean, label: string, text: string, mots = ''): string =>
  card(label, text, `<button class="tg ${on ? 'on' : ''}" data-tg="${k}" aria-label="${label}" aria-pressed="${on}"></button>`, mots);
/** Liste de choix ; `at` : attribut data- lu par le gestionnaire. */
export const select = (at: string, label: string, opts: [string, string][], cur: string, more = ''): string =>
  `<select data-${at} aria-label="${label}" ${more}>${opts.map(([v, n]) => `<option value="${esc(v)}" ${v === cur ? 'selected' : ''}>${esc(n)}</option>`).join('')}</select>`;
/** Groupe de cartes sous un titre. */
export const group = (title: string, ...cards: string[]): string => { const c = cards.join(''); return c ? `<div class="sg"><h3>${title}</h3>${c}</div>` : ''; };
export const minutes = (l: number[]): [string, string][] => l.map(m => [String(m), !m ? 'Jamais' : m < 60 ? `Après ${m} min` : `Après ${m / 60} h`]);
