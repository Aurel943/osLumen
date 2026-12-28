/** Fluidité de l'affichage : reconnaît un ordinateur qui peine à dessiner les mouvements, pour alléger les effets automatiques. */
import { on } from '../core/bus';
import { S } from '../settings/state';

/** Au-delà de cet écart entre deux images (ms), le mouvement saccade. Un écran à 30 images par seconde (33 ms) n'est pas lent. */
const SACCADE = 40;
/** Au-delà, l'affichage était suspendu, pas lent. */
const SUSPENDU = 1000;
/** Une appli qui s'ouvre peut bloquer une image longtemps : elle ne compte pas plus que cela. */
const IMAGE_MAX = 100;
/** Part d'un même geste retenue, et durée de mouvement à observer (ms) : il faut donc au moins trois gestes. */
export const GESTE_MAX = 700, OBSERVE = 2000;
const PART_LENTE = .6;

/** Vrai si les derniers gestes ont saccadé la plupart du temps. Chaque geste est la liste des écarts entre ses images (ms). */
export function saccade(gestes: readonly (readonly number[])[]): boolean {
  let vu = 0, lent = 0;
  for (let i = gestes.length - 1; i >= 0 && vu < OBSERVE; i--) {
    let geste = 0;
    for (const e of gestes[i]) {
      if (e > SUSPENDU) continue;
      const d = Math.min(e, IMAGE_MAX, GESTE_MAX - geste);
      if (d <= 0) break;
      geste += d;
      if (e > SACCADE) lent += d;
    }
    vu += geste;
  }
  return vu >= OBSERVE && lent / vu >= PART_LENTE;
}

/** Mesure les images pendant les mouvements seulement (rien ne tourne au repos), et appelle `ralenti` à la fin du geste qui le confirme. */
export function initFluidite(ralenti: () => void): void {
  let gestes: number[][] = [], geste: number[] = [], duree = 0, avant = 0, fin = 0, img = 0;
  // Rien à mesurer si la personne a choisi ses effets, ou si les flous sont déjà retirés.
  const utile = () => S.fx === 'auto' && !document.hidden && !document.body.matches('.eco,.sansflou');
  const image = (t: number) => {
    if (avant && duree < GESTE_MAX) { geste.push(t - avant); duree += t - avant; }
    avant = t;
    if (performance.now() < fin && !document.hidden) { img = requestAnimationFrame(image); return; }
    img = 0;
    if (!utile()) { gestes = []; return; }
    gestes = [...gestes.slice(-39), geste];
    if (saccade(gestes)) { gestes = []; ralenti(); }
  };
  const bouge = (ms: number) => {
    if (!utile()) return;
    fin = Math.max(fin, performance.now() + ms);
    if (!img) { geste = []; duree = avant = 0; img = requestAnimationFrame(image); }
  };
  // Le démarrage, toujours chargé, ne compte pas : on attend l'ouverture de la session.
  const arret = on('session', () => {
    arret();
    for (const e of ['animationstart', 'transitionrun']) document.addEventListener(e, () => bouge(200), true);
    document.addEventListener('pointermove', e => { if (e.buttons) bouge(100); }, { capture: true, passive: true });
    document.addEventListener('wheel', () => bouge(150), { capture: true, passive: true });
  });
}
