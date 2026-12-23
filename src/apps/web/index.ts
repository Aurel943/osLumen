import './web.css';
import { esc } from '../../core/dom';
import { inTauri } from '../../core/env';
import type { Win } from '../../wm/wm';
import { S, saveS } from '../../settings/state';
import { MOTEURS, adresse } from '../../web/moteurs';
import { openWeb } from '../../system/webwin';
import { webAilleurs } from '../../system/defauts';

const RACCOURCIS: [string, string][] = [
  ['Wikipédia', 'https://fr.wikipedia.org/'],
  ['Cartes', 'https://www.openstreetmap.org/'],
  ['Vidéos', 'https://www.youtube.com/'],
  ['Actualités', 'https://news.google.com/?hl=fr'],
  ['Météo', 'https://meteofrance.com/']
];

/** Appli de bureau : une vraie fenêtre de navigation (barre d'adresse, recherche, téléchargements). */
export function launchWeb(arg?: unknown): boolean {
  if (!inTauri()) return false;
  if (typeof arg !== 'string') openWeb();
  // Un lien suit le navigateur choisi dans Paramètres ; l'icône Navigateur ouvre toujours celui de Lumen.
  else void webAilleurs(adresse(arg, S.search)).then(ok => { if (!ok) openWeb(arg); });
  return true;
}

/** Dans un navigateur (démo en ligne) : la recherche et les sites s'ouvrent dans un nouvel onglet. */
export function initWeb(w: Win, arg?: unknown): void {
  const ouvrir = (texte: string) => window.open(adresse(texte, S.search), '_blank', 'noopener');
  w.body.innerHTML = `<div class="nav"><h2>Rechercher sur le web</h2>
  <form data-f><input type="search" data-q placeholder="Rechercher ou saisir une adresse" aria-label="Rechercher ou saisir une adresse"><select data-m aria-label="Moteur de recherche">${Object.entries(MOTEURS).map(([k, m]) => `<option value="${k}" ${S.search === k ? 'selected' : ''}>${esc(m.n)}</option>`).join('')}</select><button class="pri">Rechercher</button></form>
  <div class="raccourcis">${RACCOURCIS.map(([n, u]) => `<button data-u="${esc(u)}">${esc(n)}</button>`).join('')}</div>
  <p class="mut">Ici, les pages s’ouvrent dans un nouvel onglet. Dans Lumen OS installé, elles s’ouvrent dans une vraie fenêtre de navigation.</p></div>`;
  const q = w.body.querySelector<HTMLInputElement>('[data-q]')!;
  w.body.querySelector<HTMLFormElement>('[data-f]')!.onsubmit = e => { e.preventDefault(); if (q.value.trim()) ouvrir(q.value); };
  w.body.querySelector<HTMLSelectElement>('[data-m]')!.onchange = e => { S.search = (e.target as HTMLSelectElement).value; saveS(); };
  w.body.querySelector<HTMLElement>('.raccourcis')!.onclick = e => {
    const b = (e.target as Element).closest<HTMLElement>('[data-u]'); if (b) ouvrir(b.dataset.u!);
  };
  if (typeof arg === 'string') q.value = arg;
  setTimeout(() => q.focus(), 0);
}
