/** Paramètres › Espaces : bureaux virtuels, nommés ou non. */
import { esc } from '../../core/dom';
import { espaceDe, nomBureau } from '../../settings/espaces';
import { WALLS } from '../../settings/state';
import { MAX, editer, supprimer } from '../../shell/espaces';
import { curDesk, deskCount, deskWins, switchDesk, type Win } from '../../wm/wm';
import { card, group } from './cartes';
import { entre, libelle } from '../../shell/raccourcis';

function resume(i: number): string {
  const e = espaceDe(i), n = deskWins(i).length;
  return [i === curDesk() ? 'Affiché' : '', n ? `${n} fenêtre${n > 1 ? 's' : ''}` : 'Aucune fenêtre', e && e.wall !== null ? `fond ${e.wall < 0 ? 'ma photo' : WALLS[e.wall]?.n ?? ''}` : '', e?.silence ? 'ne pas déranger' : '', e?.barre ? 'barre à part' : '', e?.vpn ? 'VPN' : ''].filter(Boolean).join(' · ');
}
export const espacesSection = (): string => group('Vos espaces', ...Array.from({ length: deskCount() }, (_, i) => {
  const e = espaceDe(i);
  return card(`${e ? `<i class="pas" style="background:${e.couleur}"></i>` : ''}${esc(nomBureau(i))}`, esc(resume(i)), `<span class="btns">${deskCount() > 1 ? `<button data-es="x" data-i="${i}" aria-label="Supprimer ${esc(nomBureau(i))}">Supprimer</button>` : ''}<button data-es="m" data-i="${i}">${e ? 'Modifier…' : 'Nommer…'}</button>${i === curDesk() ? '' : `<button data-es="v" data-i="${i}">Afficher</button>`}</span>`, 'bureau virtuel espace');
}), card('Nouvel espace', 'Un bureau à part : ses fenêtres, sa couleur, son fond d’écran, ses fichiers récents, ses notifications et son VPN. Tout revient après un redémarrage.', `<span class="btns"><button class="pri" data-es="n" ${deskCount() >= MAX ? 'disabled' : ''}>Créer…</button></span>`, 'travail études perso jeux'))
  + group('Passer de l’un à l’autre', card('Au clavier et à la souris', `${[libelle('apres'), libelle('avant')].filter(Boolean).map(l => l + ', ').join('')}le nom de l’espace à gauche de la barre des tâches, ou la vue des tâches${entre('taches')}`.replace(/^./, c => c.toUpperCase()), '', 'raccourcis'));

export function espacesClick(_w: Win, t: HTMLElement): boolean {
  const a = t.dataset.es, i = +(t.dataset.i ?? 0); if (!a) return false;
  if (a === 'n') void editer(null); else if (a === 'm') void editer(i); else if (a === 'v') switchDesk(i); else supprimer(i);
  return true;
}
