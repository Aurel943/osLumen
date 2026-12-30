import type { Zone } from './snap';

/** Description d'une appli enregistrée auprès du gestionnaire de fenêtres. */
export interface AppDef {
  /** Nom affiché. */
  n: string;
  /** Autres mots qui la trouvent dans la recherche, sans accents ni majuscules. */
  k?: string;
  /** Couleur de l'icône. */
  c: string;
  /** Glyphe SVG de l'icône. */
  g: string;
  /** Taille d'ouverture. */
  w: number; h: number;
  /** Une seule fenêtre à la fois : rouvrir l'appli ramène la fenêtre existante. */
  single?: boolean;
  /** Absente du menu Démarrer et de la recherche (ex. Visionneuse). */
  hidden?: boolean;
  /** Lancement à part (ex. fenêtre native du Navigateur) : renvoie true si aucune fenêtre Lumen n'est à ouvrir. */
  launch?: (arg?: unknown) => boolean;
  /** Construit le contenu de la fenêtre. */
  init: (w: Win, arg?: unknown) => void;
}

/** Fenêtre ouverte. Les crochets on* sont posés par l'appli. */
export interface Win {
  id: string;
  app: string;
  el: HTMLElement;
  body: HTMLElement;
  max: boolean;
  /** Zone d'ancrage (moitié, quart, tiers…), avec la taille d'avant pour la décrocher. */
  snap?: Zone | null;
  prev?: { w: string; h: string } | null;
  /** Bureau virtuel de la fenêtre (0 : le premier). */
  desk?: number;
  /** Argument d'ouverture (ex. chemin du fichier), gardé pour rouvrir la session. */
  arg?: unknown;
  /** Dernier élément qui avait le clavier dans la fenêtre. */
  foc?: HTMLElement | null;
  title(t: string): void;
  refresh?: () => void;
  /** Appli à fenêtre unique rouverte avec un argument (ex. un jour du calendrier). */
  reopen?: (arg: unknown) => void;
  onresize?: () => void;
  onclose?: () => void;
  /** Fermée : ce qui arrive ensuite (fichier lu, micro ouvert) doit être rendu aussitôt. Son élément reste un instant, le temps de sa sortie. */
  ferme?: boolean;
  onkey?: (e: KeyboardEvent) => void;
  /** Renvoie false pour empêcher la fermeture (ex. modifications non enregistrées). */
  canClose?: (() => boolean) | null;
}
