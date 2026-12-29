/**
 * Raccourcis clavier Ctrl + Alt + touche : leur liste, la touche choisie pour chacun (Paramètres › Clavier et langue) et
 * leur nom à l'écran. Ce qu'ils font est dans shortcuts.ts. Seules les touches changées sont gardées, dans `S.raccourcis`.
 */
import { inTauri } from '../core/env';
import { S } from '../settings/state';

/** Identifiant, touche d'origine (KeyboardEvent.key en minuscules), description. */
export const RACCOURCIS = [
  ['menu', ' ', 'Menu Démarrer (ou touche Super seule, dans Lumen OS installé)'],
  ['assistant', 'a', 'Assistant (demander en français)'],
  ['term', 't', 'Terminal'],
  ['files', 'e', 'Fichiers'],
  ['monitor', 'm', 'Moniteur système'],
  ['bureau', 'd', 'Afficher le bureau'],
  ['fermer', 'w', 'Fermer la fenêtre active'],
  ['gauche', 'arrowleft', 'Ancrer à gauche (moitié, ou quart depuis un quart)'],
  ['droite', 'arrowright', 'Ancrer à droite (moitié, ou quart depuis un quart)'],
  ['haut', 'arrowup', 'Agrandir, ou quart du haut depuis une moitié'],
  ['bas', 'arrowdown', 'Restaurer, quart du bas depuis une moitié, ou réduire'],
  ['dispositions', 'z', 'Dispositions de la fenêtre active'],
  ['taches', 'tab', 'Vue des tâches et bureaux virtuels'],
  ['avant', 'pageup', 'Bureau virtuel précédent'],
  ['apres', 'pagedown', 'Bureau virtuel suivant'],
  ['widgets', 'g', 'Widgets (météo, agenda, note rapide)'],
  ['capture', 's', 'Capturer une zone ou une fenêtre (ou Maj + Impr. écran ; Alt + Impr. écran : la fenêtre active)'],
  ['historique', 'u', 'Annuler un geste récent (réglage, fenêtre fermée, fichier…)'],
  ['emojis', 'j', 'Émojis'],
  ['clavier', 'k', 'Clavier à l’écran'],
  ['clip', 'v', 'Historique du presse-papiers'],
  ['filmer', 'r', 'Enregistrer l’écran en vidéo, ou arrêter l’enregistrement'],
  ['verrouiller', 'l', 'Verrouiller'],
] as const;
export type Raccourci = (typeof RACCOURCIS)[number][0];

const origine = (id: Raccourci): string => RACCOURCIS.find(r => r[0] === id)![1];
/** Touche du raccourci ; vide : aucune. */
export const toucheDe = (id: Raccourci): string => { const k = S.raccourcis[id]; return typeof k === 'string' ? k : origine(id); };
/** Raccourci attaché à une touche ; celui que la personne a choisi passe avant une touche d'origine. */
export const parTouche = (k: string): Raccourci | undefined => (k ? RACCOURCIS.find(r => S.raccourcis[r[0]] === k) ?? RACCOURCIS.find(r => toucheDe(r[0]) === k) : undefined)?.[0];
export const change = (id: Raccourci): boolean => toucheDe(id) !== origine(id);
export const origineDe = origine;
/** Donne une touche à un raccourci (vide : aucune). Le raccourci qui l'avait prend l'ancienne touche. */
export function donnerTouche(id: Raccourci, k: string): void {
  const autre = parTouche(k), avant = toucheDe(id), r = { ...S.raccourcis };
  const poser = (i: Raccourci, t: string) => { if (t === origine(i)) delete r[i]; else r[i] = t; };
  poser(id, k); if (autre && autre !== id) poser(autre, avant);
  S.raccourcis = r;
}

const NOMS: Record<string, string> = { ' ': 'Espace', arrowleft: '←', arrowright: '→', arrowup: '↑', arrowdown: '↓', tab: 'Tab', pageup: 'Page préc.', pagedown: 'Page suiv.', home: 'Début', end: 'Fin', insert: 'Inser', enter: 'Entrée' };
export const nomTouche = (k: string): string => NOMS[k] ?? k.toUpperCase();
/** « Ctrl + Alt + T », ou rien si le raccourci n'a plus de touche. */
export const libelle = (id: Raccourci): string => { const k = toucheDe(id); return k ? `Ctrl + Alt + ${nomTouche(k)}` : ''; };
/** « (Ctrl + Alt + T) » précédé d'une espace, à la fin d'un texte ; rien sans touche. */
export const entre = (id: Raccourci, suite = ''): string => { const l = libelle(id); return l ? ` (${l}${suite})` : ''; };

/** Touche tapée, telle que gardée ; ou pourquoi elle ne convient pas. Null : une touche comme Ctrl ou Maj, on attend la suivante. */
export function lireTouche(e: Pick<KeyboardEvent, 'key' | 'code' | 'shiftKey'>): { k: string } | { non: string } | null {
  const k = e.code === 'Space' ? ' ' : e.key.toLowerCase();
  if (/^(control|alt|shift|meta|super|altgraph|capslock|numlock|os|hyper|fn)$/.test(k)) return null;
  if (e.code.startsWith('Numpad')) return { non: 'Le pavé numérique ne peut pas servir de raccourci.' };
  if (/^f\d+$/.test(k)) return { non: 'Ctrl + Alt + F1 à F12 sont réservés au système.' };
  if (k === 'delete' || k === 'backspace') return { non: 'Cette touche est réservée au système.' };
  if (NOMS[k]) return { k };
  // Lettres, chiffres et signes du clavier, accents compris : ceux que bureau_x.rs sait reconnaître.
  if (!/^[!-~¡-ÿ]$/.test(k)) return { non: 'Cette touche ne peut pas servir de raccourci.' };
  if (e.shiftKey && !/\p{L}/u.test(k)) return { non: 'Appuyez sur la touche seule, sans Maj.' };
  return { k };
}

let ecoute: ((k: string) => void) | null = null;
/** Pendant le choix d'une touche, les raccourcis n'agissent pas : la touche va à `f`. Null : fini. */
export const ecouter = (f: ((k: string) => void) | null): void => { ecoute = f; };
/** Raccourci pris par la session pendant le choix d'une touche ; vrai s'il a été reçu. */
export function recevoir(k: string): boolean { if (!ecoute) return false; ecoute(k); return true; }

let envoye = '';
/** Touches changées : bulles d'aide de la barre, et touches réservées dans toutes les applis (session Lumen OS). */
export function syncRaccourcis(): void {
  const l = RACCOURCIS.map(r => toucheDe(r[0])).filter(Boolean).map(k => (k === ' ' ? 'space' : k)), s = l.join();
  if (s === envoye) return;
  envoye = s;
  document.querySelectorAll<HTMLElement>('[data-rac-t]').forEach(b => { b.title = b.dataset.racT! + entre(b.dataset.rac as Raccourci); });
  if (inTauri()) void import('@tauri-apps/api/core').then(m => m.invoke('raccourcis_set', { touches: l })).catch(() => { envoye = ''; });
}
