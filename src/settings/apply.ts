import { hwBrightness } from '../system/brightness';
import { $ } from '../core/dom';
import { S, Q, wallURL } from './state';

const mq = matchMedia('(prefers-color-scheme: dark)');

/** Applique les réglages à l'interface : thème, accent, fond d'écran, luminosité, icônes de la zone de notification. */
export function apply(): void {
  const root = document.documentElement.dataset.theme;
  const mode = S.theme === 'auto' ? (root === 'dark' || root === 'light' ? root : (mq.matches ? 'dark' : 'light')) : S.theme;
  document.body.dataset.mode = mode;
  document.body.style.setProperty('--ac', S.accent);
  const u = wallURL(S.wall); $('#desk').style.backgroundImage = u; $('#lock').style.backgroundImage = u;
  $('#dim').style.opacity = hwBrightness() ? '0' : ((100 - S.bright) / 100 * .75).toFixed(2);
  $('#night').classList.toggle('on', S.night);
  const silent = Q.mute || !S.vol;
  $('#tVol').style.opacity = silent ? '.55' : '1';
  $('#tVol .w1').style.display = !silent ? '' : 'none';
  $('#tVol .w2').style.display = !silent && S.vol > 50 ? '' : 'none';
  $('#tVol .x').style.display = silent ? '' : 'none';
  document.body.classList.toggle('eco', Q.eco);
  $('#tWifi').classList.toggle('off', !navigator.onLine);
  $('#usrN').textContent = S.user; $('#avL').textContent = (S.user.trim()[0] || 'U').toUpperCase();
  $<HTMLInputElement>('#qb').value = String(S.bright); $<HTMLInputElement>('#qv').value = String(S.vol);
  $('#trayL').setAttribute('aria-label', `Paramètres rapides · volume ${Q.mute ? 'coupé' : S.vol + ' %'}`);
}

/** Suit le thème du système et celui imposé par la page hôte (attribut data-theme). */
export function initApply(): void {
  mq.addEventListener?.('change', apply);
  new MutationObserver(apply).observe(document.documentElement, { attributes: true, attributeFilter: ['data-theme'] });
}
