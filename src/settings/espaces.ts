/**
 * Espaces : un bureau virtuel à qui on donne un nom (« Travail », « Études »…) garde aussi sa couleur, son fond d'écran,
 * ses fichiers récents, sa barre des tâches, ses notifications et son VPN. Un bureau sans nom suit les réglages communs.
 * Ici, seulement les données ; l'interface est dans shell/espaces.ts.
 */
import { emit } from '../core/bus';
import { store } from '../core/store';
import { S, saveS } from './state';

export interface Espace {
  id: string; nom: string; couleur: string;
  /** Fond d'écran ; null : le même que partout. */ wall: number | null;
  /** Ne pas déranger tant que l'espace est affiché. */ silence: boolean;
  /** Applis muettes dans cet espace, en plus de celles qui le sont partout. */ muets: string[];
  /** Barre des tâches propre ; null : la barre commune. */ barre: string[] | null;
  /** VPN connecté tant que l'espace est affiché ; vide : aucun. */ vpn: string;
}
interface Etat { l: (Espace | null)[]; ici: number }
export const COULEURS = ['#3d8bfd', '#2a9d8f', '#ff7a59', '#e0607e', '#7c5cd6', '#d9a400', '#5b8c3a'];
export const MODELES: [string, string][] = [['Travail', '#3d8bfd'], ['Études', '#7c5cd6'], ['Perso', '#2a9d8f'], ['Jeux', '#e0607e']];

const VIDE = { muets: [] as string[], barre: null, vpn: '', silence: false, wall: null };
function etat(): Etat {
  const e = store.get<Partial<Etat>>('espaces', {});
  return { l: Array.isArray(e.l) ? e.l.map(x => (x && typeof x.nom === 'string' && x.nom ? { ...VIDE, ...x } : null)) : [], ici: Math.max(0, Number(e.ici) || 0) };
}
function garder(e: Etat): void { while (e.l.length && !e.l.at(-1)) e.l.pop(); store.set('espaces', e); }

/** Un élément par bureau, null pour un bureau sans nom. */
export const espaces = (): (Espace | null)[] => etat().l;
export const espaceDe = (bureau: number): Espace | null => etat().l[bureau] ?? null;
/** Bureau affiché à la fin de la session précédente. */
export const bureauGarde = (): number => etat().ici;
export const courant = (): Espace | null => { const e = etat(); return e.l[e.ici] ?? null; };
export const nomBureau = (i: number): string => espaceDe(i)?.nom ?? `Bureau ${i + 1}`;
/** « l'espace Travail », « le bureau 2 ». */
export const leBureau = (i: number): string => { const e = espaceDe(i); return e ? `l’espace ${e.nom}` : `le bureau ${i + 1}`; };

export const nouvelEspace = (nom: string, couleur: string): Espace => ({ id: Date.now().toString(36) + Math.floor(Math.random() * 1296).toString(36), nom, couleur, ...VIDE });
export function poserEspace(bureau: number, x: Espace | null): void {
  const e = etat(); while (e.l.length <= bureau) e.l.push(null);
  e.l[bureau] = x; garder(e); emit('espaces');
}
export const changerCourant = (d: Partial<Espace>): void => { const e = etat(), x = e.l[e.ici]; if (x) poserEspace(e.ici, { ...x, ...d }); };
export function setIci(n: number): boolean { const e = etat(); if (e.ici === n) return false; e.ici = n; garder(e); return true; }
/** Le bureau n vient d'être supprimé : les suivants avancent d'un rang. */
export function retirerBureau(n: number): void { const e = etat(); if (n < e.l.length) { e.l.splice(n, 1); garder(e); emit('espaces'); } }
/** Remet un bureau à la place n (annulation). */
export function insererBureau(n: number, x: Espace | null): void { const e = etat(); while (e.l.length < n) e.l.push(null); e.l.splice(n, 0, x); garder(e); emit('espaces'); }

// ---------------------------------------------------------------- réglages qui dépendent de l'espace affiché

export const fondActuel = (): number => courant()?.wall ?? S.wall;
export const accentActuel = (): string => courant()?.couleur ?? S.accent;
/** Fond choisi : celui de l'espace s'il a le sien, sinon le fond commun. */
export function choisirFondEcran(i: number): void { const e = courant(); if (e && e.wall !== null) changerCourant({ wall: i }); else { S.wall = i; saveS(); } }
export function choisirAccent(c: string): void { if (courant()) changerCourant({ couleur: c }); else { S.accent = c; saveS(); } }
/** Clé du stockage des fichiers récents. */
export const cleRecents = (): string => { const e = courant(); return e ? `recent-${e.id}` : 'recent'; };
