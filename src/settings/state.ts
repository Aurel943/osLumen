import { store } from '../core/store';
import { estCouleur } from './lisible';

/** Couleurs d'accentuation proposées. */
export const ACC = ['#ff7a59', '#2a9d8f', '#3d8bfd', '#e0607e', '#d9a400', '#5b8c3a', '#6c7a89'];

export interface Wall { n: string; sky: [string, string]; sun: string; h: [string, string, string] }
export const WALLS: Wall[] = [
  { n: 'Lagon', sky: ['#0f4c5c', '#f4a261'], sun: '#ffe8c2', h: ['#2a9d8f', '#1d6f6a', '#0b3d3a'] },
  { n: 'Désert', sky: ['#c8553d', '#f6d08e'], sun: '#fff3d6', h: ['#e9a86b', '#c8703f', '#7a3b22'] },
  { n: 'Prairie', sky: ['#9cc9e8', '#e8f3e0'], sun: '#fffbe6', h: ['#8fbf6a', '#5f9a45', '#2f5e2a'] },
  { n: 'Nuit', sky: ['#0b132b', '#3a506b'], sun: '#e9eef5', h: ['#25335a', '#18223f', '#0b1124'] },
  { n: 'Glacier', sky: ['#d8ecf3', '#9fc6d8'], sun: '#ffffff', h: ['#bcd9e6', '#7fa9c0', '#3e6680'] }
];

/** Fond d'écran n° i, dessiné en SVG et renvoyé comme valeur CSS url(...). */
export function wallURL(i: number): string {
  const w = WALLS[i] || WALLS[0];
  const svg = `<svg xmlns="http://www.w3.org/2000/svg" viewBox="0 0 1600 900" preserveAspectRatio="xMidYMid slice"><defs><linearGradient id="g" x1="0" y1="0" x2="0" y2="1"><stop offset="0" stop-color="${w.sky[0]}"/><stop offset="1" stop-color="${w.sky[1]}"/></linearGradient><radialGradient id="s"><stop offset=".55" stop-color="${w.sun}"/><stop offset="1" stop-color="${w.sun}" stop-opacity="0"/></radialGradient></defs><rect width="1600" height="900" fill="url(#g)"/><circle cx="1130" cy="400" r="150" fill="url(#s)"/><path d="M0 560C300 470 520 600 800 520S1300 560 1600 490V900H0Z" fill="${w.h[0]}"/><path d="M0 660C260 590 480 710 760 645S1260 690 1600 615V900H0Z" fill="${w.h[1]}"/><path d="M0 770C320 700 600 810 900 750S1400 785 1600 735V900H0Z" fill="${w.h[2]}"/></svg>`;
  return `url("data:image/svg+xml,${encodeURIComponent(svg)}")`;
}

export type Theme = 'auto' | 'light' | 'dark';
export type Fx = 'auto' | 'full' | 'light';
/** Bord de l'écran où se range la barre des tâches. */
export type BarrePlace = 'bas' | 'haut' | 'gauche' | 'droite';
export type BarreTaille = 'petite' | 'normale' | 'grande';
export interface Settings { theme: Theme; accent: string; /** Fond d'écran ; -1 : photo de la personne. */ wall: number; night: boolean; bright: number; vol: number; user: string; /** Appli de bureau : plein écran sans bordure au démarrage. */ shell: boolean;
  /** Effets visuels (flou, animations) ; « auto » les allège sans carte graphique ou si le système demande moins d'animations, et retire les flous si l'affichage saccade. */ fx: Fx;
  /** Verrouillage automatique après ce nombre de minutes d'inactivité (0 : jamais), si un code est défini. */ lockAfter: number;
  /** Moteur de recherche du Navigateur (clé de MOTEURS). */ search: string;
  /** Rouvrir les fenêtres de la dernière session au déverrouillage. */ restore: boolean;
  /** Historique du presse-papiers (Ctrl + Alt + V). */ clipHist: boolean;
  /** Accessibilité : contraste élevé, taille de l'affichage (%, appli de bureau). */ contrast: boolean; zoom: number;
  /** Taille de l'affichage choisie d'après l'écran ; null : réglages d'avant ce choix, décidé au démarrage. */ zoomAuto: boolean | null;
  /** Résolution choisie pour chaque écran : « auto », « fin » ou « LARGEURxHAUTEUR ». */ ecrans: Record<string, string>;
  /** Alimentation (session Lumen OS) : minutes avant l'extinction de l'écran, la veille sur secteur et sur batterie (0 : jamais). */ screenOff: number; sleepAc: number; sleepBatt: number;
  /** Alertes de batterie à 20 et 10 %. */ battAlert: boolean;
  /** Mode nuit automatique, de nightFrom à nightTo (« HH:MM »). */ nightAuto: boolean; nightFrom: string; nightTo: string;
  /** Clavier choisi (« fr:oss »), vide : celui du système. */ kbd: string;
  /** Sauvegarde automatique, et disque externe où la ranger (vide : l'ordinateur). */ backupEvery: 'off' | 'day' | 'week'; backupDisk: string;
  /** Antivirus : analyse des fichiers qui arrivent, et analyse rapide régulière. */ avWatch: boolean; avEvery: 'off' | 'day' | 'week';
  /** Pavé tactile et souris (session Lumen OS) : vitesses de -10 à 10. */ tap: boolean; padNatural: boolean; padSpeed: number; padTyping: boolean; mouseNatural: boolean; mouseSpeed: number; leftHanded: boolean;
  /** Alimentation : mode « Performances » hors économiseur ; économiseur activé seul à 20 %. */ perf: boolean; ecoAuto: boolean;
  /** Recherche dans le contenu des documents. */ contenu: boolean;
  /** Versions précédentes des documents, et place maximale en Go. */ versions: boolean; versionsGo: number;
  /** Journal de confidentialité tenu. */ confid: boolean;
  /** Modèle de l'assistant employé (vide : aucun, les phrases courantes seulement). */ modele: string;
  /** Modèle que la carte graphique fait tourner plus vite ici, une fois mesuré (vide : aucun). Un autre modèle reste au processeur. */ carte: string;
  /** Photo de profil (data:), vide : l'initiale du nom. */ avatar: string;
  /** Force des sons de Lumen OS (0 à 100), alarmes exceptées. */ sons: number;
  /** Applis dont les notifications ne s'affichent pas. */ muets: string[];
  /** Ne pas déranger automatique, de dndFrom à dndTo (« HH:MM »). */ dndAuto: boolean; dndFrom: string; dndTo: string;
  /** Touches changées des raccourcis Ctrl + Alt (voir shell/raccourcis.ts) ; vide : raccourci coupé. */ raccourcis: Record<string, string>;
  /** Couleurs personnelles déjà choisies, la dernière d'abord. */ couleurs: string[];
  /** Applis ouvertes avec la session (« notes », « x:firefox »), et applis de l'ordinateur qui le demandent mais sont coupées. */ demarrage: string[]; autoNon: string[];
  /** Agrandissement de la loupe (0 : fermée) ; clavier à l'écran ouvert. */ loupe: number; clavierEcran: boolean;
  /** Barre des tâches : taille, bord de l'écran, et masquée tant qu'on n'en a pas besoin. */ barreTaille: BarreTaille; barrePlace: BarrePlace; barreAuto: boolean }
export const DEFAULTS: Readonly<Settings> = { theme: 'auto', accent: ACC[0], wall: 0, night: false, bright: 100, vol: 60, user: 'Utilisateur', shell: false, fx: 'auto', lockAfter: 10, search: 'google', restore: true, clipHist: true, contrast: false, zoom: 100, zoomAuto: true, ecrans: {},
  screenOff: 10, sleepAc: 0, sleepBatt: 20, battAlert: true, nightAuto: false, nightFrom: '21:00', nightTo: '07:00', kbd: '', backupEvery: 'off', backupDisk: '', avWatch: true, avEvery: 'week',
  tap: true, padNatural: true, padSpeed: 0, padTyping: true, mouseNatural: false, mouseSpeed: 0, leftHanded: false, perf: false, ecoAuto: true, contenu: true, versions: true, versionsGo: 10, confid: true, modele: '', carte: '', avatar: '', sons: 100, muets: [], dndAuto: false, dndFrom: '22:00', dndTo: '07:00', raccourcis: {}, couleurs: [], demarrage: [], autoNon: [], loupe: 0, clavierEcran: false,
  barreTaille: 'normale', barrePlace: 'bas', barreAuto: false };

/** Réglages persistants (clé « set » du stockage), chargés par loadSettings au démarrage. */
export const S: Settings = structuredClone(DEFAULTS) as Settings;
export function loadSettings(): void {
  const v = store.get<Partial<Settings>>('set', {});
  Object.assign(S, structuredClone(DEFAULTS), v);
  // Réglages restaurés ou modifiés à la main : une couleur illisible ne doit pas casser l'affichage.
  if (!estCouleur(S.accent)) S.accent = DEFAULTS.accent;
  S.couleurs = Array.isArray(S.couleurs) ? S.couleurs.filter(estCouleur) : [];
  if (!S.raccourcis || typeof S.raccourcis !== 'object') S.raccourcis = {};
  if (Object.keys(v).length && v.zoomAuto === undefined) S.zoomAuto = null;
}
let vu: () => void = () => {};
/** Appelée avant chaque enregistrement (historique des réglages, voir suivi.ts). */
export const avantSaveS = (f: () => void): void => { vu = f; };
export const saveS = (): boolean => { vu(); return store.set('set', S); };
// Copie : une liste de DEFAULTS remplie ensuite ne doit pas devenir la valeur d'origine.
export function resetSettings(): void { Object.assign(S, structuredClone(DEFAULTS)); saveS(); }

/** Bascules des paramètres rapides (non persistées). Wi-Fi, Bluetooth et sourdine reflètent le système dans l'appli. */
export const Q = { wifi: true, bt: true, air: false, eco: false, dnd: false, mute: false };
export type QuickKey = keyof typeof Q;
