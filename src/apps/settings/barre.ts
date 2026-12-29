/** Paramètres › Apparence › Barre des tâches : taille, position, masquage. */
import { PLACES, TAILLES, placeBarre } from '../../settings/barre';
import { S, type BarrePlace, type BarreTaille } from '../../settings/state';
import { card, group, toggle } from './cartes';

const choix = (at: string, l: [string, string][], cur: string): string =>
  `<div class="seg">${l.map(([k, n]) => `<button data-${at}="${k}" class="${k === cur ? 'on' : ''}" aria-pressed="${k === cur}">${n}</button>`).join('')}</div>`;

export const barreSection = (): string => group('Barre des tâches',
  card('Taille de la barre', 'Ses boutons et ses icônes suivent', choix('btaille', TAILLES, S.barreTaille), 'petite grande hauteur icônes'),
  card('Position de la barre', 'Le bord de l’écran où elle se range', choix('bplace', PLACES, placeBarre()), 'haut bas gauche droite verticale côté'),
  toggle('barreAuto', S.barreAuto, 'Masquer automatiquement la barre', 'Elle laisse toute la place aux fenêtres et revient quand la souris touche le bord de l’écran', 'cacher disparaître plein écran'));

/** Clic sur un de ces réglages ; vrai s'il a été reconnu (l'appelant enregistre et applique). */
export function barreClick(t: HTMLElement): boolean {
  const d = t.dataset;
  if (d.btaille) S.barreTaille = d.btaille as BarreTaille;
  else if (d.bplace) S.barrePlace = d.bplace as BarrePlace;
  else if (d.tg === 'barreAuto') S.barreAuto = !S.barreAuto;
  else return false;
  return true;
}
