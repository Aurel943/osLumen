/** Annuler : tout ce qui vient d'être fait et peut se défaire, le plus récent en haut. */
import './historique.css';
import { esc } from '../../core/dom';
import { on } from '../../core/bus';
import { gestes, type Genre } from '../../core/historique';
import { G, tile } from '../../core/glyphs';
import type { Win } from '../../wm/wm';
import { undo } from '../undo';

const GENRES: Record<Genre, [string, string, string]> = {
  fichier: ['Fichiers', G.dir, '#f2b33d'], reglage: ['Réglages', G.settings, '#6c7a89'], fenetre: ['Fenêtres', G.apps, '#3d8bfd'],
  bureau: ['Bureau', G.ecran, '#2a9d8f'], espace: ['Espaces', G.apps, '#7c5cd6'], agenda: ['Agenda', G.cal, '#d9a400']
};
/** « à l'instant », « il y a 5 min », « à 14:32 ». */
export function ilYa(t: number, n = Date.now()): string {
  const m = Math.floor((n - t) / 60_000);
  return m < 1 ? 'à l’instant' : m < 60 ? `il y a ${m} min` : `à ${new Date(t).toLocaleTimeString('fr-FR', { hour: '2-digit', minute: '2-digit' })}`;
}

export function initHistorique(w: Win): void {
  let filtre: Genre | '' = '';
  const dessiner = () => {
    const tous = [...gestes()].reverse(), la = (Object.keys(GENRES) as Genre[]).filter(g => tous.some(x => x.genre === g));
    if (filtre && !la.includes(filtre)) filtre = '';
    const l = tous.filter(g => !filtre || g.genre === filtre), a = document.activeElement as HTMLElement | null, i = a && w.body.contains(a) ? a.dataset.id : undefined;
    w.body.innerHTML = `<div class="hist"><p class="mut">Vos derniers gestes, depuis l’ouverture de la session. Chaque ligne s’annule seule, sans toucher aux autres.</p>
${la.length > 1 ? `<div class="hf"><button data-f="" class="${filtre ? '' : 'on'}">Tout</button>${la.map(g => `<button data-f="${g}" class="${filtre === g ? 'on' : ''}">${GENRES[g][0]}</button>`).join('')}</div>` : ''}
<ul>${l.map(g => `<li class="${g.etat}">${tile(GENRES[g.genre][2], GENRES[g.genre][1], 30)}<span><b>${esc(g.texte)}</b><small>${ilYa(g.quand)}</small></span>${g.etat === 'annule' ? '<em>Annulé</em>' : `<button data-id="${g.id}" ${g.etat === 'encours' ? 'disabled' : ''} aria-label="Annuler : ${esc(g.texte)}">Annuler</button>`}</li>`).join('')}</ul>
${l.length ? '' : '<p class="vide">Rien à annuler pour l’instant.<br>Une fenêtre fermée, un fichier déplacé, un réglage changé ou une icône retirée apparaîtront ici.</p>'}</div>`;
    if (i) (w.body.querySelector<HTMLElement>(`[data-id="${i}"]`) ?? w.body.querySelector<HTMLElement>('[data-id]'))?.focus();
  };
  w.body.onclick = e => {
    const d = (e.target as Element).closest<HTMLElement>('button')?.dataset; if (!d) return;
    if (d.f !== undefined) { filtre = d.f as Genre | ''; dessiner(); }
    else if (d.id) void undo(+d.id);
  };
  w.onkey = e => { if (e.ctrlKey && !e.altKey && e.key.toLowerCase() === 'z') { e.preventDefault(); w.body.querySelector<HTMLElement>('[data-id]')?.click(); } };
  w.refresh = dessiner; dessiner();
  const fini = on('historique', dessiner), t = setInterval(dessiner, 30_000);
  w.onclose = () => { fini(); clearInterval(t); };
}
