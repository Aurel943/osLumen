import type { SysInfo } from '../system/info';
import type { Zone } from '../wm/snap';
import type { Win } from '../wm/types';
import type { Presse } from '../system/presse';

/** Bus d'événements minimal entre modules, pour éviter les imports circulaires. */
export interface Events {
  /** Nouvelle mesure des infos système (toutes les 2 s). */
  'sys': [SysInfo];
  /** Le système de fichiers a changé et vient d'être enregistré. */
  'fs:changed': [];
  /** Modèle de l'assistant : installé, retiré ou en téléchargement. */
  'assistant': [];
  /** La conversation avec l'assistant a avancé. */
  'dialogue': [];
  /** La carte graphique n'a pas pu faire tourner le modèle : retour au processeur. */
  'carte:panne': [];
  /** Caméra, micro ou Internet utilisés, ou coupés à une appli. */
  'confid': [];
  /** Presse-papiers des fichiers : éléments coupés, copiés ou collés. */
  'clip': [];
  /** Dossiers épinglés dans la colonne de Fichiers. */
  'favoris': [];
  /** Presse-papiers de l'ordinateur changé (session Lumen OS). */
  'presse': [Presse];
  /** Applis épinglées à la barre des tâches ou au menu Démarrer, ou posées sur le bureau. */
  'epingles': [];
  /** Applis installées sur l'ordinateur : liste, icônes ou démarrage en cours. */
  'applis': [];
  /** Écrans branchés, résolution ou taille de l'affichage changés d'eux-mêmes. */
  'ecrans': [];
  /** Vue des tâches fermée. */
  'taches:fin': [];
  /** L'écran vient d'être verrouillé. */
  'lock': [];
  /** Enregistrement de l'écran commencé ou fini. */
  'enregistrement': [];
  /** Les fenêtres ont changé (ouverture, focus, réduction, fermeture). */
  'wm:change': [];
  /** Fenêtre sur le point d'être fermée, encore en place. */
  'wm:closing': [Win];
  /** Fenêtre ancrée par la personne : son identifiant et sa zone. */
  'wm:snapped': [string, Zone];
  /** Une appli va s'ouvrir : les panneaux du shell se ferment. */
  'wm:opening': [];
  /** Une notification vient d'être ajoutée. */
  'notif': [];
  /** L'état des mises à jour a changé (recherche, installation). */
  'updates': [];
  /** Les événements du calendrier ont changé. */
  'events': [];
  /** Les fenêtres des autres applis ont changé (session Lumen OS sur Linux). */
  'ext:change': [];
  /** Une fenêtre d'une autre appli (ou du Navigateur) vient de passer au premier plan. */
  'ext:active': [number];
  /** Bureaux virtuels : bureau affiché, nombre de bureaux ou fenêtre déplacée. */
  'desk': [];
  /** Bureau virtuel n supprimé. */
  'desk:removed': [number];
  /** Bureau virtuel ajouté à la place n, avant d'autres. */
  'desk:added': [number];
  /** La session vient de s'ouvrir, fenêtres précédentes comprises. */
  'session': [];
  /** Antivirus : analyse, quarantaine ou protections. */
  'security': [];
  /** Coffre des mots de passe ouvert, fermé ou modifié. */
  'vault': [];
  /** Historique des gestes annulables. */
  'historique': [];
  /** Barre des tâches : taille, position ou masquage changés. */
  'barre': [];
  /** Espaces : créé, modifié, supprimé ou affiché. */
  'espaces': [];
  /** Les réglages ne peuvent pas être enregistrés : la raison. */
  'stockage': [string];
  /** Le journal des erreurs a changé. */
  'journal': [];
}
type Any = (...a: never[]) => void;
const L = new Map<keyof Events, Any[]>();

/** Abonne f à l'événement ; renvoie la fonction de désabonnement. */
export function on<K extends keyof Events>(ev: K, f: (...a: Events[K]) => void): () => void {
  const fs = L.get(ev) ?? [];
  fs.push(f as Any);
  L.set(ev, fs);
  return () => { const l = L.get(ev); if (l) L.set(ev, l.filter(x => x !== f)); };
}
export function emit<K extends keyof Events>(ev: K, ...a: Events[K]): void {
  L.get(ev)?.forEach(f => (f as (...x: Events[K]) => void)(...a));
}
