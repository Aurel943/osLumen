import { syncEnergie } from '../system/materiel';
import { hwBrightness } from '../system/brightness';
import { $ } from '../core/dom';
import { S, Q } from './state';
import { accentActuel, fondActuel } from './espaces';
import { fondCSS } from './image';
import { accentTexte, accentVisible, surAccent } from './lisible';
import { syncRaccourcis } from '../shell/raccourcis';
import { margesApplis, poserBarre } from './barre';
import { initVerre, poserVerre } from './verre';
import { setZoom } from '../system/controls';
import { inTauri } from '../core/env';
import { hwNight, syncNight } from '../system/nuit';

let zoomed = 100, wallSent: number | null = null;
/** La photo choisie comme fond d'écran a changé : les autres écrans la relisent. */
export const fondChange = (): void => { wallSent = null; };
/** Photo de profil, ou l'initiale du nom. */
export function peindreAvatar(e: HTMLElement): void { e.textContent = S.avatar ? '' : (S.user.trim()[0] || 'U').toUpperCase(); e.style.backgroundImage = S.avatar ? `url("${S.avatar}")` : ''; e.classList.toggle('photo', !!S.avatar); }

const mq = matchMedia('(prefers-color-scheme: dark)');
const calm = matchMedia('(prefers-reduced-motion: reduce)');
let soft = false;
/** Affichage sans carte graphique : les effets automatiques sont allégés. */
export function setSoftRender(v: boolean): void { soft = v; apply(); }
let lent = false;
/** L'affichage saccade : les effets automatiques perdent leurs flous et gardent leurs animations, jusqu'à la fermeture de Lumen OS. */
export function retirerFlous(): void { lent = true; apply(); }
export const flousRetires = (): boolean => S.fx === 'auto' && lent;
/** Effets allégés : pas de flou, pas d'animation (plus fluide sur un petit PC ou une machine virtuelle). */
export const lightFx = (): boolean => S.fx === 'light' || (S.fx === 'auto' && (soft || calm.matches));

let essai: string | null = null;
function teinter(): void {
  const c = essai ?? accentActuel(), sombre = document.body.dataset.mode === 'dark', vu = accentVisible(c, sombre, S.contrast), st = document.body.style;
  st.setProperty('--ac', vu); st.setProperty('--acink', surAccent(vu)); st.setProperty('--act', accentTexte(c, sombre, S.contrast));
}
/** Montre une couleur d'accentuation sans la choisir ; null : retour à la vraie. */
export function essayerAccent(c: string | null): void { essai = c; teinter(); }

/** Applique les réglages à l'interface : thème, accent, fond d'écran, luminosité, icônes de la zone de notification. */
export function apply(): void {
  const root = document.documentElement.dataset.theme;
  const mode = S.theme === 'auto' ? (root === 'dark' || root === 'light' ? root : (mq.matches ? 'dark' : 'light')) : S.theme;
  document.body.dataset.mode = mode;
  teinter();
  syncRaccourcis();
  const fond = fondActuel(), u = fondCSS(fond); $('#desk').style.backgroundImage = u; $('#lock').style.backgroundImage = u;
  // Écrans supplémentaires (session Lumen OS) : même fond d'écran.
  if (inTauri() && fond !== wallSent) { wallSent = fond; import('@tauri-apps/api/event').then(m => m.emit('lumen:fond', fond)).catch(() => { /* aucun autre écran */ }); }
  $('#dim').style.opacity = hwBrightness() ? '0' : ((100 - S.bright) / 100 * .75).toFixed(2);
  $('#night').classList.toggle('on', S.night && !hwNight());
  void syncNight(apply);
  void syncEnergie();
  const silent = Q.mute || !S.vol;
  $('#tVol').style.opacity = silent ? '.55' : '1';
  $('#tVol .w1').style.display = !silent ? '' : 'none';
  $('#tVol .w2').style.display = !silent && S.vol > 50 ? '' : 'none';
  $('#tVol .x').style.display = silent ? '' : 'none';
  document.body.classList.toggle('eco', Q.eco || lightFx() || S.contrast);
  // Un choix fait dans Paramètres efface la mesure : revenir à « Automatique » redonne leur chance aux flous.
  if (S.fx !== 'auto') lent = false;
  document.body.classList.toggle('sansflou', flousRetires());
  document.body.classList.toggle('contrast', S.contrast);
  // Appli de bureau : vrai zoom de la page (textes, icônes, fenêtres), les coordonnées restent justes.
  if (S.zoom !== zoomed) { zoomed = S.zoom; setZoom(S.zoom / 100).catch(() => { /* zoom refusé */ }); }
  poserBarre();
  poserVerre(u, S.fx === 'auto' && !document.body.classList.contains('eco'));
  void autresApplis(mode === 'dark');
  $('#tWifi').classList.toggle('off', !navigator.onLine);
  $('#usrN').textContent = S.user; peindreAvatar($('#avL'));
  $<HTMLInputElement>('#qb').value = String(S.bright); $<HTMLInputElement>('#qv').value = String(S.vol);
  $('#trayL').setAttribute('aria-label', `Paramètres rapides · volume ${Q.mute ? 'coupé' : S.vol + ' %'}`);
}

let envoye = '';
/** Session Lumen OS : les autres applis prennent le même thème, la même couleur et la même taille. */
async function autresApplis(sombre: boolean): Promise<void> {
  if (!inTauri()) return;
  const m = margesApplis(), px = (n: number) => Math.round(n * S.zoom / 100);
  const a = { sombre, accent: accentVisible(S.accent, sombre, S.contrast), zoom: S.zoom, marges: { haut: px(m.haut), droite: px(m.droite), bas: px(m.bas), gauche: px(m.gauche) }, contraste: S.contrast }, s = JSON.stringify(a);
  if (s === envoye) return;
  envoye = s;
  const { invoke } = await import('@tauri-apps/api/core');
  await invoke('apparence_set', { a }).catch(() => { envoye = ''; });
}

/** Suit le thème du système et celui imposé par la page hôte (attribut data-theme). */
export function initApply(): void {
  initVerre();
  mq.addEventListener?.('change', apply);
  calm.addEventListener?.('change', apply);
  new MutationObserver(apply).observe(document.documentElement, { attributes: true, attributeFilter: ['data-theme'] });
}
