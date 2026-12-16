import { $ } from '../core/dom';
import { G } from '../core/glyphs';
import { S, Q, saveS, type QuickKey } from '../settings/state';
import { apply } from '../settings/apply';
import { openApp, refreshApp } from '../wm/wm';
import { battText, renderTray } from './tray';

type TileKey = QuickKey | 'night';
const TILES: [TileKey, string, string][] = [['wifi', 'Wi-Fi', G.wifi], ['bt', 'Bluetooth', G.bt], ['air', 'Mode avion', G.air], ['eco', 'Économiseur', G.eco], ['night', 'Mode nuit', G.moon], ['dnd', 'Ne pas déranger', G.dnd]];

/** Tuiles des paramètres rapides (Wi-Fi, Bluetooth… simulés ; le mode nuit est un vrai réglage). */
export function renderQuick(): void {
  $('#tiles').innerHTML = TILES.map(([k, l, g]) => {
    const on = k === 'night' ? S.night : Q[k];
    return `<button class="tile ${on ? 'on' : ''}" data-k="${k}" aria-pressed="${on}"><b><svg viewBox="0 0 24 24">${g}</svg></b>${l}</button>`;
  }).join('');
  $('#batt').textContent = battText();
}

export function initQuick(): void {
  $('#tiles').onclick = e => {
    const b = (e.target as Element).closest<HTMLElement>('[data-k]'); if (!b) return;
    const k = b.dataset.k as TileKey;
    if (k === 'night') { S.night = !S.night; saveS(); }
    else {
      Q[k] = !Q[k];
      if (k === 'air' && Q.air) { Q.wifi = false; Q.bt = false; }
      if ((k === 'wifi' || k === 'bt') && Q[k]) Q.air = false;
    }
    apply(); renderQuick(); renderTray(); refreshApp('settings');
  };
  $<HTMLInputElement>('#qb').oninput = e => { S.bright = +(e.target as HTMLInputElement).value; apply(); saveS(); };
  $<HTMLInputElement>('#qv').oninput = e => { S.vol = +(e.target as HTMLInputElement).value; apply(); saveS(); };
  $('#qs').onclick = () => openApp('settings');
}
