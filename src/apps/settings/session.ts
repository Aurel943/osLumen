/** Paramètres propres à la session Lumen OS : pavé tactile et souris, applis par défaut. */
import { S, saveS } from '../../settings/state';
import { poserPointeur, type Presents } from '../../system/pointeur';
import { DEF, LUMEN, NOMS, chargerDefauts, choisirDefaut } from '../../system/defauts';
import { errText } from '../../system/controls';
import { toast } from '../../shell/toast';
import type { Win } from '../../wm/wm';
import { card, group, select, toggle } from './cartes';

let ici: Presents | null = null;

export async function sesLoad(w: Win): Promise<void> {
  [ici] = await Promise.all([poserPointeur(), chargerDefauts()]);
  if (w.el.isConnected) w.refresh!();
}

const vitesse = (k: string, label: string, v: number) => card(label, '', `<small class="mut">Lente</small><input type="range" min="-10" max="10" value="${v}" data-pt="${k}" aria-label="${label}"><small class="mut">Rapide</small>`, 'pointeur curseur');

/** Appareils : pavé tactile (s'il y en a un) et souris. */
export function pointeurSection(): string {
  if (!ici) return '';
  return (ici.pave ? group('Pavé tactile',
    toggle('tap', S.tap, 'Toucher pour cliquer', 'Un doigt : clic ; deux doigts : clic droit', 'touchpad trackpad tapoter'),
    toggle('padNatural', S.padNatural, 'Défilement naturel', 'La page suit vos doigts, comme sur un téléphone', 'touchpad trackpad sens inverser'),
    toggle('padTyping', S.padTyping, 'Coupé pendant la frappe', 'Évite les clics involontaires avec la paume', 'touchpad trackpad'),
    vitesse('padSpeed', 'Vitesse du pavé tactile', S.padSpeed)) : '')
    + (ici.souris || ici.pave ? group('Souris',
      vitesse('mouseSpeed', 'Vitesse de la souris', S.mouseSpeed),
      toggle('mouseNatural', S.mouseNatural, 'Inverser le sens de la molette', 'La page suit le mouvement de la molette', 'défilement naturel'),
      toggle('leftHanded', S.leftHanded, 'Boutons pour gaucher', 'Échange le clic gauche et le clic droit', 'gauche droite')) : '');
}

/** Système : appli qui ouvre chaque type de fichier et de lien. */
export function defautsSection(): string {
  const l = DEF.filter(c => NOMS[c.cle]);
  return l.length ? group('Applis par défaut', ...l.map(c => {
    const opts = c.applis.map((a): [string, string] => [a.id, a.id === 'lumen' ? `${LUMEN[c.cle] ?? 'Lumen OS'} (Lumen OS)` : a.nom]);
    if (!opts.some(([i]) => i === c.actuel)) opts.unshift([c.actuel, 'Choisir…']);
    return card(NOMS[c.cle][0], '', select(`def="${c.cle}"`, NOMS[c.cle][0], opts, c.actuel), 'ouvrir avec défaut ' + NOMS[c.cle][1]);
  })) : '';
}

const BASCULES = ['tap', 'padNatural', 'padTyping', 'mouseNatural', 'leftHanded'] as const;
export function sesClick(w: Win, t: HTMLElement): boolean {
  const k = BASCULES.find(x => x === t.dataset.tg);
  if (!k) return false;
  S[k] = !S[k]; saveS(); void poserPointeur(); w.refresh!();
  return true;
}
export function sesInput(t: HTMLInputElement): boolean {
  const k = t.dataset.pt as 'padSpeed' | 'mouseSpeed' | undefined;
  if (!k) return false;
  S[k] = +t.value; saveS(); void poserPointeur();
  return true;
}
export function sesChange(w: Win, t: HTMLSelectElement): boolean {
  if (!t.dataset.def) return false;
  if (t.value) choisirDefaut(t.dataset.def, t.value).catch(e => toast('Réglage impossible', errText(e), 'error')).finally(() => { if (w.el.isConnected) w.refresh!(); });
  return true;
}
