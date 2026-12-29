/** Paramètres propres à la session Lumen OS : pavé tactile et souris, applis par défaut. */
import { S, saveS } from '../../settings/state';
import { poserPointeur, type Presents } from '../../system/pointeur';
import { DEF, LUMEN, NOMS, chargerDefauts, choisirDefaut } from '../../system/defauts';
import { autostartListe, errText, type Auto } from '../../system/controls';
import { emetteurs, muette, taire, toast } from '../../shell/toast';
import { esc } from '../../core/dom';
import { installedApps, type Installed } from '../../system/launcher';
import { estInstallee, existe, icoAppli, nomAppli } from '../../shell/applis';
import { setAuto, setDemarrage } from '../../shell/demarrage';
import { getApps, type Win } from '../../wm/wm';
import { card, group, select, toggle } from './cartes';

let ici: Presents | null = null, autos: Auto[] = [], installees: Installed[] = [];

export async function sesLoad(w: Win): Promise<void> {
  [ici, , autos, installees] = await Promise.all([poserPointeur(), chargerDefauts(), autostartListe(), installedApps()]);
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

/** Système : applis ouvertes avec la session, et applis qui peuvent envoyer des notifications. */
export function demarrageSection(): string {
  const APPS = getApps(), l = S.demarrage.filter(existe);
  const choix: [string, string][] = [['', 'Choisir…'],
    ...Object.keys(APPS).filter(a => !APPS[a].hidden && !l.includes(a)).map((a): [string, string] => [a, APPS[a].n]).sort((a, b) => a[1].localeCompare(b[1], 'fr')),
    ...installees.filter(i => !l.includes('x:' + i.cle)).map((i): [string, string] => ['x:' + i.cle, i.name])];
  return group('Applis au démarrage',
    ...l.map(a => card(`<span class="dema">${icoAppli(a, 28)}${esc(nomAppli(a))}</span>`, '', `<span class="btns"><button data-demx="${esc(a)}" aria-label="Ne plus ouvrir ${esc(nomAppli(a))} au démarrage">Retirer</button></span>`, 'démarrage session')),
    ...autos.filter(a => !l.some(x => estInstallee(x) && x === 'x:' + a.cle)).map(a => toggle(`auto:${esc(a.cle)}`, !S.autoNon.includes(a.cle), esc(a.name), 'S’ouvre d’elle-même avec la session', 'démarrage')),
    card('Ouvrir une appli avec la session', 'Elle s’ouvre dès le premier déverrouillage', select('demarre', 'Appli à ouvrir au démarrage', choix, ''), 'démarrage automatique lancer'))
    + group('Notifications',
      toggle('dndAuto', S.dndAuto, 'Ne pas déranger automatique', 'S’active et se coupe tout seul aux heures choisies. Les notifications restent dans la liste ; les alarmes et les alertes importantes s’affichent quand même.', 'horaire programmer nuit silence'),
      S.dndAuto ? card('Horaires de Ne pas déranger', S.dndFrom === S.dndTo ? 'Choisissez deux heures différentes' : '', `<label>De <input type="time" data-time="dndFrom" value="${esc(S.dndFrom)}" aria-label="Début de Ne pas déranger" required></label><label>à <input type="time" data-time="dndTo" value="${esc(S.dndTo)}" aria-label="Fin de Ne pas déranger" required></label>`) : '',
      ...emetteurs().map(a => toggle(`notif:${esc(a)}`, !muette(a), esc(a), muette(a) ? 'Ne s’affichent pas' : '', 'notifications appli silence')));
}

const BASCULES = ['tap', 'padNatural', 'padTyping', 'mouseNatural', 'leftHanded'] as const;
export function sesClick(w: Win, t: HTMLElement): boolean {
  const g = t.dataset.tg ?? '', x = t.dataset.demx;
  if (x) { setDemarrage(x, false); w.refresh!(); return true; }
  if (g.startsWith('auto:')) { const c = g.slice(5); setAuto(c, S.autoNon.includes(c)); w.refresh!(); return true; }
  if (g.startsWith('notif:')) { const a = g.slice(6); taire(a, !muette(a)); w.refresh!(); return true; }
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
  if ('demarre' in t.dataset) { if (t.value) { setDemarrage(t.value, true); w.refresh!(); } return true; }
  if (!t.dataset.def) return false;
  if (t.value) choisirDefaut(t.dataset.def, t.value).catch(e => toast('Réglage impossible', errText(e), 'error')).finally(() => { if (w.el.isConnected) w.refresh!(); });
  return true;
}
