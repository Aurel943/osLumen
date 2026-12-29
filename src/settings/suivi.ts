/** Historique des réglages : chaque réglage changé par la personne peut revenir à sa valeur d'avant. */
import { noter } from '../core/historique';
import { refreshApp } from '../wm/wm';
import { checkDnd } from '../shell/calme';
import { setClavier } from '../shell/clavier';
import { setLoupe } from '../shell/loupe';
import { renderQuick } from '../shell/quick';
import { setBrightness } from '../system/brightness';
import { majContenu } from '../system/contenu';
import { suivreEcrans } from '../system/ecran';
import { poserPointeur } from '../system/pointeur';
import { setKeyboard } from '../system/region';
import { setWatch } from '../system/security';
import { reglerConfid } from '../system/confid';
import { reglerVersions } from '../system/versions';
import { inTauri } from '../core/env';
import { MOTEURS } from '../web/moteurs';
import { apply } from './apply';
import { S, WALLS, avantSaveS, saveS, type Settings } from './state';

const oui = (v: unknown): string => (v ? 'activé' : 'coupé');
const min = (v: unknown): string => (v ? `${v} min` : 'jamais');
const lequel = (m: Record<string, string>) => (v: unknown): string => m[String(v)] ?? String(v);
type L = [string, ((v: never) => string)?, (() => unknown)?];
/** Réglages suivis : nom, valeur en mots, et ce qu'il faut relancer. Les autres changent seuls, ou trop souvent (volume). */
const NOMS: Partial<Record<keyof Settings, L>> = {
  theme: ['Mode de couleur', lequel({ auto: 'automatique', light: 'clair', dark: 'sombre' })], accent: ['Couleur d’accentuation'], wall: ['Fond d’écran', (v: number) => (v < 0 ? 'ma photo' : WALLS[v]?.n ?? '')],
  fx: ['Effets visuels', lequel({ auto: 'automatiques', full: 'complets', light: 'allégés' })], night: ['Mode nuit', oui], nightAuto: ['Mode nuit automatique', oui], nightFrom: ['Début du mode nuit', String], nightTo: ['Fin du mode nuit', String],
  bright: ['Luminosité', (v: number) => `${v} %`, () => setBrightness(S.bright)], user: ['Nom affiché', String], avatar: ['Photo de profil'], lockAfter: ['Verrouillage automatique', min], search: ['Moteur de recherche', (v: string) => MOTEURS[v as keyof typeof MOTEURS]?.n ?? v],
  restore: ['Rouvrir les fenêtres', oui], clipHist: ['Historique du presse-papiers', oui], contrast: ['Contraste élevé', oui], zoom: ['Taille de l’affichage', (v: number) => `${v} %`], zoomAuto: ['Taille automatique', oui, suivreEcrans], ecrans: ['Résolution de l’écran', undefined, suivreEcrans],
  screenOff: ['Extinction de l’écran', min], sleepAc: ['Veille sur secteur', min], sleepBatt: ['Veille sur batterie', min], battAlert: ['Alertes de batterie', oui], kbd: ['Clavier', undefined, () => (inTauri() && S.kbd ? setKeyboard(S.kbd) : undefined)],
  backupEvery: ['Sauvegarde automatique', lequel({ off: 'jamais', day: 'chaque jour', week: 'chaque semaine' })], avWatch: ['Analyse des fichiers qui arrivent', oui, () => setWatch(S.avWatch)], avEvery: ['Analyse régulière', lequel({ off: 'jamais', day: 'chaque jour', week: 'chaque semaine' })],
  tap: ['Toucher pour cliquer', oui, poserPointeur], padNatural: ['Défilement naturel du pavé', oui, poserPointeur], padSpeed: ['Vitesse du pavé tactile', undefined, poserPointeur], padTyping: ['Pavé coupé pendant la frappe', oui, poserPointeur], mouseNatural: ['Défilement naturel de la souris', oui, poserPointeur], mouseSpeed: ['Vitesse de la souris', undefined, poserPointeur], leftHanded: ['Souris de gaucher', oui, poserPointeur],
  perf: ['Mode Performances', oui], ecoAuto: ['Économiseur automatique', oui], contenu: ['Recherche dans les documents', oui, majContenu], confid: ['Journal de confidentialité', oui, reglerConfid], versions: ['Versions des documents', oui, reglerVersions], versionsGo: ['Place pour les versions', (v: number) => `${v} Go`, reglerVersions], sons: ['Force des sons', (v: number) => `${v} %`], muets: ['Notifications des applis'], dndAuto: ['Ne pas déranger automatique', oui, () => checkDnd()], dndFrom: ['Début de Ne pas déranger', String, () => checkDnd()], dndTo: ['Fin de Ne pas déranger', String, () => checkDnd()], raccourcis: ['Raccourcis clavier'], demarrage: ['Applis au démarrage'], autoNon: ['Applis au démarrage'],
  barreTaille: ['Taille de la barre des tâches', String], barrePlace: ['Position de la barre des tâches', String], barreAuto: ['Barre des tâches masquée', oui],
  loupe: ['Loupe', (v: number) => (v ? `× ${v}` : 'fermée'), () => setLoupe(S.loupe)], clavierEcran: ['Clavier à l’écran', oui, () => setClavier(S.clavierEcran)],
};

let vu: Settings;
const pareil = (a: unknown, b: unknown): boolean => a === b || JSON.stringify(a) === JSON.stringify(b);
/** Changements depuis la dernière fois, sans ceux que Lumen fait lui-même (horaires du mode nuit, taille automatique). */
export function changes(avant: Settings, apres: Settings): (keyof Settings)[] {
  return (Object.keys(NOMS) as (keyof Settings)[]).filter(k => !pareil(avant[k], apres[k])
    && !(k === 'night' && avant.nightAuto && apres.nightAuto) && !(k === 'zoom' && avant.zoomAuto && apres.zoomAuto) && !(k === 'zoomAuto' && avant.zoomAuto === null) && !(k === 'user' && avant.user === 'Utilisateur'));
}
function suivre(): void {
  const l = changes(vu, S), avant = Object.fromEntries(l.map(k => [k, vu[k]]));
  vu = structuredClone(S);
  if (!l.length) return;
  const [nom, mots] = NOMS[l[0]]!, v = S[l[0]];
  noter('reglage', mots ? `${nom} : ${mots(v as never)}` : `${nom} : changé`, () => {
    Object.assign(S, structuredClone(avant)); saveS(); apply(); renderQuick();
    for (const f of new Set(l.map(k => NOMS[k]![2]))) void Promise.resolve(f?.()).catch(() => { /* matériel absent */ });
    refreshApp('settings'); refreshApp('security');
  }, `r:${l.join()}`);
}
export function initSuivi(): void { vu = structuredClone(S); avantSaveS(suivre); }
