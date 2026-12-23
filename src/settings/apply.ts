import { hwBrightness } from '../system/brightness';
import { $ } from '../core/dom';
import { S, Q, wallURL } from './state';
import { setZoom } from '../system/controls';
import { inTauri } from '../core/env';
import { dress, inDress, realZoom } from '../system/habillage';
import { hwNight, syncNight } from '../system/nuit';

let zoomed = 100, wallSent = -1;

const mq = matchMedia('(prefers-color-scheme: dark)');
const calm = matchMedia('(prefers-reduced-motion: reduce)');
let soft = false;
/** Affichage sans carte graphique : les effets automatiques sont allégés. */
export function setSoftRender(v: boolean): void { soft = v; apply(); }
/** Effets allégés : pas de flou, pas d'animation (plus fluide sur un petit PC ou une machine virtuelle). */
export const lightFx = (): boolean => S.fx === 'light' || (S.fx === 'auto' && (soft || calm.matches));

/** Applique les réglages à l'interface : thème, accent, fond d'écran, luminosité, icônes de la zone de notification. */
export function apply(): void {
  const root = document.documentElement.dataset.theme;
  const mode = S.theme === 'auto' ? (root === 'dark' || root === 'light' ? root : (mq.matches ? 'dark' : 'light')) : S.theme;
  document.body.dataset.mode = mode;
  document.body.style.setProperty('--ac', S.accent);
  const u = wallURL(S.wall); $('#desk').style.backgroundImage = u; $('#lock').style.backgroundImage = u;
  // Écrans supplémentaires (session Lumen OS) : même fond d'écran.
  if (inTauri() && S.wall !== wallSent) { wallSent = S.wall; import('@tauri-apps/api/event').then(m => m.emit('lumen:fond', S.wall)).catch(() => { /* aucun autre écran */ }); }
  $('#dim').style.opacity = hwBrightness() ? '0' : ((100 - S.bright) / 100 * .75).toFixed(2);
  $('#night').classList.toggle('on', S.night && !hwNight());
  void syncNight(apply);
  const silent = Q.mute || !S.vol;
  $('#tVol').style.opacity = silent ? '.55' : '1';
  $('#tVol .w1').style.display = !silent ? '' : 'none';
  $('#tVol .w2').style.display = !silent && S.vol > 50 ? '' : 'none';
  $('#tVol .x').style.display = silent ? '' : 'none';
  document.body.classList.toggle('eco', Q.eco || lightFx() || S.contrast);
  document.body.classList.toggle('contrast', S.contrast);
  // Appli de bureau : vrai zoom de la page (textes, icônes, fenêtres), les coordonnées restent justes.
  const z = realZoom(S.zoom);
  // (Dans la session, dress s'en charge, avec l'échelle des autres applis.)
  if (!inDress() && z !== zoomed) { zoomed = z; setZoom(z / 100).catch(() => { /* zoom refusé */ }); }
  // En thème automatique, rien au-dessus de Lumen n'impose de mode : clair.
  dress(S.theme === 'auto' ? false : mode === 'dark', S.accent, z, S.contrast);
  $('#tWifi').classList.toggle('off', !navigator.onLine);
  $('#usrN').textContent = S.user; $('#avL').textContent = (S.user.trim()[0] || 'U').toUpperCase();
  $<HTMLInputElement>('#qb').value = String(S.bright); $<HTMLInputElement>('#qv').value = String(S.vol);
  $('#trayL').setAttribute('aria-label', `Paramètres rapides · volume ${Q.mute ? 'coupé' : S.vol + ' %'}`);
}

/** Suit le thème du système et celui imposé par la page hôte (attribut data-theme). */
export function initApply(): void {
  mq.addEventListener?.('change', apply);
  calm.addEventListener?.('change', apply);
  new MutationObserver(apply).observe(document.documentElement, { attributes: true, attributeFilter: ['data-theme'] });
}
