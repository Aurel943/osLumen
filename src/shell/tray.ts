import { $ } from '../core/dom';
import { on } from '../core/bus';
import { Q } from '../settings/state';
import { G } from '../core/glyphs';
import { CONFID, enCours, nomConfid } from '../system/confid';
import { openApp } from '../wm/wm';
import { urgent } from './toast';
import { lastInfo } from '../system/live';

/** Texte de pied des paramètres rapides : état réel de la batterie. */
export function battText(): string {
  const i = lastInfo(), b = i?.battery;
  const t = !i ? 'Batterie…' : b ? `Batterie ${b.level} %${b.charging ? ' · en charge' : ''}` : i.source === 'système' ? 'Sur secteur' : 'Batterie inconnue';
  return t + (Q.eco ? ' · économie' : '');
}

/** Zone de notification : jauge de batterie, Wi-Fi barré hors ligne, infobulle. */
export function renderTray(): void {
  const i = lastInfo(); if (!i) return;
  const b = i.battery;
  $('#tBat').style.display = b || i.source === 'navigateur' ? '' : 'none';
  $('#tBatF').setAttribute('width', String(b ? Math.max(1, 11 * b.level / 100) : 11));
  $('#tBatF').style.opacity = b && b.charging ? '.35' : '';
  $('#tBatC').hidden = !(b && b.charging);
  // L'icône suit l'accès au réseau (Wi-Fi ou câble) : barrée seulement hors ligne.
  $('#tWifi').classList.toggle('off', !i.online);
  const net = !i.online ? 'Hors ligne' : 'Connecté' + (i.link ? ` (${i.link})` : '');
  $('#trayL').title = `${net} · ${battText()}`;
  const bt = $('#batt'); if (bt) bt.textContent = battText();
}

/** Témoin de la caméra et du micro : un clic dit quelle appli s'en sert. */
function temoin(): void {
  const b = $('#temoin'), l = enCours(), q = [...new Set(l.map(u => u.quoi))].sort();
  b.hidden = !l.length;
  b.innerHTML = q.map(x => `<svg viewBox="0 0 24 24" aria-hidden="true">${x === 'camera' ? G.cam : G.micro}</svg>`).join('');
  b.title = l.map(u => `${nomConfid(u.app)} utilise ${u.quoi === 'camera' ? 'la caméra' : 'le micro'}`).join('\n');
  b.setAttribute('aria-label', b.title);
  // Coupée au lancement par Lumen, l'appli a pu être ouverte autrement : la personne doit le savoir.
  for (const u of l) if (u.quoi === 'camera' && CONFID?.coupes[u.app]?.includes('camera') && !dit.has(u.app)) { dit.add(u.app); urgent('Caméra utilisée malgré la coupure', `${nomConfid(u.app)} était déjà ouverte, ou ne vient pas de Lumen OS. Fermez-la pour l’arrêter.`, null, () => openApp('privacy')); }
}
const dit = new Set<string>();

export function initTray(): void {
  on('sys', renderTray); on('confid', temoin); on('applis', temoin);
  $('#temoin').onclick = () => openApp('privacy');
}
