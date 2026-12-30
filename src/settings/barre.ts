/**
 * Barre des tâches : taille, bord de l'écran, et masquage automatique (son comportement est dans shell/masquer.ts).
 * Tout passe par des variables CSS posées sur `body` :
 * - `--be` : épaisseur ; `--bt`, `--bs`, `--bl` : bouton, dessin et logo ;
 * - `--eh`, `--ed`, `--eb`, `--eg` (haut, droite, bas, gauche) : place de la barre, pour ce qui s'ouvre à côté d'elle ;
 * - `--rh`, `--rd`, `--rb`, `--rg` : place réellement retirée au bureau et aux fenêtres (aucune quand elle se masque).
 */
import { emit } from '../core/bus';
import { S, type BarrePlace, type BarreTaille } from './state';

export const PLACES: [BarrePlace, string][] = [['bas', 'Bas'], ['haut', 'Haut'], ['gauche', 'Gauche'], ['droite', 'Droite']];
export const TAILLES: [BarreTaille, string][] = [['petite', 'Petite'], ['normale', 'Normale'], ['grande', 'Grande']];
interface Mesures { /** Épaisseur de la barre. */ barre: number; /** Côté d'un bouton d'appli. */ bouton: number; /** Icône d'appli. */ icone: number; dessin: number; logo: number }
const MESURES: Record<BarreTaille, Mesures> = {
  petite: { barre: 40, bouton: 38, icone: 22, dessin: 18, logo: 24 },
  normale: { barre: 48, bouton: 44, icone: 26, dessin: 20, logo: 28 },
  grande: { barre: 60, bouton: 56, icone: 36, dessin: 26, logo: 38 },
};
/** Bord sensible laissé à découvert quand la barre se masque : la souris qui le touche la fait revenir. */
export const BORD = 3;

export const mesures = (): Mesures => MESURES[S.barreTaille] ?? MESURES.normale;
export const placeBarre = (): BarrePlace => (PLACES.some(([p]) => p === S.barrePlace) ? S.barrePlace : 'bas');
export const verticale = (): boolean => placeBarre() === 'gauche' || placeBarre() === 'droite';

export interface Marges { haut: number; droite: number; bas: number; gauche: number }
/** Place `n` prise sur le bord où est la barre. */
export const marges = (n: number, p = placeBarre()): Marges => ({ haut: 0, droite: 0, bas: 0, gauche: 0, [p]: n });
/** Place que les fenêtres des autres applis laissent libre, en pixels de la page. */
export const margesApplis = (): Marges => marges(S.barreAuto ? BORD : mesures().barre);
/** Distance entre un point et le bord de l'écran où est la barre. */
export const duBord = (p: BarrePlace, x: number, y: number, l: number, t: number): number => (p === 'haut' ? y : p === 'gauche' ? x : p === 'droite' ? l - 1 - x : t - 1 - y);
/** Point collé à la barre, à la hauteur du bouton `r`, où ouvrir un menu ; `dessus` : le menu s'ouvre vers le haut. */
export function pres(r: { left: number; top: number; right: number; bottom: number }): { x: number; y: number; dessus: boolean } {
  const p = placeBarre();
  return p === 'haut' ? { x: r.left, y: r.bottom + 6, dessus: false } : p === 'gauche' ? { x: r.right + 6, y: r.top, dessus: false }
    : p === 'droite' ? { x: r.left - 6, y: r.top, dessus: false } : { x: r.left, y: r.top - 6, dessus: true };
}

let posee = '';
/** Applique les réglages de la barre ; les fenêtres et les icônes du bureau suivent la place qui reste. */
export function poserBarre(): void {
  const m = mesures(), p = placeBarre(), sig = `${p} ${m.barre} ${S.barreAuto}`;
  if (sig === posee) return;
  const avant = posee; posee = sig;
  const b = document.body, v = (n: string, x: number) => b.style.setProperty(n, `${x}px`);
  b.dataset.barre = p; b.classList.toggle('vert', verticale()); b.classList.toggle('barreauto', S.barreAuto);
  v('--be', m.barre); v('--bt', m.bouton); v('--bs', m.dessin); v('--bl', m.logo);
  const e = marges(m.barre), r = marges(S.barreAuto ? 0 : m.barre);
  for (const k of ['haut', 'droite', 'bas', 'gauche'] as const) { v(`--e${k[0]}`, e[k]); v(`--r${k[0]}`, r[k]); }
  emit('barre');
  // Au démarrage, rien n'est encore à déplacer.
  if (avant) dispatchEvent(new Event('resize'));
}
