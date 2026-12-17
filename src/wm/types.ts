/** Description d'une appli enregistrée auprès du gestionnaire de fenêtres. */
export interface AppDef {
  /** Nom affiché. */
  n: string;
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
  /** Ancrée sur une moitié d'écran, avec sa taille d'avant. */
  half?: boolean;
  prev?: { w: string; h: string } | null;
  title(t: string): void;
  refresh?: () => void;
  onresize?: () => void;
  onclose?: () => void;
  onkey?: (e: KeyboardEvent) => void;
  /** Renvoie false pour empêcher la fermeture (ex. modifications non enregistrées). */
  canClose?: (() => boolean) | null;
}
