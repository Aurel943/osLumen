/**
 * Volume, micro et luminosité réglés avec les touches du clavier (session Lumen OS, niveaux.rs) : le niveau s'affiche
 * un instant en bas de l'écran, aussi quand il est verrouillé.
 */
import './niveau.css';
import { $, h } from '../core/dom';
import { inTauri } from '../core/env';
import { S, Q, saveS } from '../settings/state';
import { apply } from '../settings/apply';
import { setBrightness } from '../system/brightness';
import { refreshApp } from '../wm/wm';
import { renderQuick } from './quick';
import { play } from './sound';

export interface Niveau { quoi: 'son' | 'micro' | 'lum'; valeur: number | null; muet: boolean; sens: number }

const HP = '<path d="M4 9.5h3.5L12 6v12l-4.5-3.5H4z"/>';
const I = {
  son: HP + '<path d="M15.5 9.5a3.5 3.5 0 0 1 0 5M18 7a7 7 0 0 1 0 10"/>', muet: HP + '<path d="M16 10l4 4M20 10l-4 4"/>',
  micro: '<rect x="9" y="3.5" width="6" height="10.5" rx="3"/><path d="M5.5 11.5a6.5 6.5 0 0 0 13 0M12 18v3"/>', microx: '<rect x="9" y="3.5" width="6" height="10.5" rx="3"/><path d="M5.5 11.5a6.5 6.5 0 0 0 13 0M12 18v3M4 4l16 16"/>',
  lum: '<circle cx="12" cy="12" r="4"/><path d="M12 2.5v2M12 19.5v2M2.5 12h2M19.5 12h2M5.3 5.3l1.4 1.4M17.3 17.3l1.4 1.4M5.3 18.7l1.4-1.4M17.3 6.7l1.4-1.4"/>'
};
/** Titre, dessin et valeur montrés. */
export function decrire(n: Niveau): { titre: string; dessin: string; pc: number; texte: string } {
  const pc = n.muet ? 0 : n.valeur ?? 0;
  if (n.quoi === 'lum') return { titre: 'Luminosité', dessin: I.lum, pc, texte: `${pc} %` };
  if (n.quoi === 'micro') return { titre: 'Micro', dessin: n.muet ? I.microx : I.micro, pc, texte: n.muet ? 'Coupé' : `${pc} %` };
  return { titre: 'Volume', dessin: n.muet || !pc ? I.muet : I.son, pc, texte: n.muet ? 'Muet' : `${pc} %` };
}

let timer = 0;
export function montrerNiveau(n: Niveau): void {
  let e = $('#niv'); if (!e) { e = h('div'); e.id = 'niv'; e.setAttribute('role', 'status'); document.body.append(e); }
  const d = decrire(n);
  e.innerHTML = `<svg viewBox="0 0 24 24" aria-hidden="true">${d.dessin}</svg><i><b style="width:${d.pc}%"></b></i><span>${d.texte}</span>`;
  e.setAttribute('aria-label', `${d.titre} : ${d.texte}`);
  clearTimeout(timer); timer = window.setTimeout(() => e.remove(), 1600);
}

function recu(n: Niveau): void {
  if (n.quoi === 'son') { S.vol = n.valeur ?? S.vol; Q.mute = n.muet; }
  if (n.quoi === 'lum') {
    // Écran que l'ordinateur ne sait pas régler : le voile de Lumen prend le relais.
    if (n.valeur === null) { n.valeur = Math.max(30, Math.min(100, Math.round(S.bright / 5) * 5 + n.sens * 5)); setBrightness(n.valeur); } else S.bright = Math.max(30, n.valeur);
  }
  saveS(); apply(); montrerNiveau(n);
  if (!$('#quick').hidden) renderQuick();
  refreshApp('settings');
  if (n.quoi === 'son' && n.sens) play('tick');
}

/** Touches vues par la page : seulement écran verrouillé, où Lumen tient le clavier. */
const TOUCHES: Record<string, string> = { AudioVolumeUp: 'sonplus', AudioVolumeDown: 'sonmoins', AudioVolumeMute: 'sonmuet', MicrophoneVolumeMute: 'micromuet', MicrophoneToggle: 'micromuet', BrightnessUp: 'lumplus', BrightnessDown: 'lummoins' };
export function toucheNiveau(e: KeyboardEvent): boolean {
  const t = TOUCHES[e.key]; if (!t) return false;
  if (inTauri()) { e.preventDefault(); void import('@tauri-apps/api/core').then(m => m.invoke('niveau_touche', { touche: t })).catch(() => { /* hors de la session */ }); }
  return true;
}
export function initNiveau(): void { if (inTauri()) void import('@tauri-apps/api/event').then(m => m.listen<Niveau>('lumen:niveau', e => recu(e.payload))); }
