import { $ } from '../core/dom';
import { on } from '../core/bus';
import { Q } from '../settings/state';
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
  $('#tWifi').classList.toggle('off', !Q.wifi || !i.online);
  const net = !i.online ? 'Hors ligne' : Q.wifi ? 'Connecté' + (i.link ? ` (${i.link})` : '') : 'Wi-Fi désactivé';
  $('#trayL').title = `${net} · ${battText()}`;
  const bt = $('#batt'); if (bt) bt.textContent = battText();
}

export function initTray(): void { on('sys', renderTray); }
