/** Chemin relatif à la racine du système de fichiers (navigateur : arbre JSON ; Tauri : dossier personnel). */
export type Path = string[];

/** Élément d'un dossier. */
export interface Entry {
  name: string;
  dir: boolean;
  /** Image affichable dans la Visionneuse. */
  image: boolean;
}

/** Dossier proposé dans la colonne de gauche de Fichiers. */
export interface Place { path: Path; label: string }

/** Dossiers usuels. */
export interface Special {
  desktop: Path;
  documents: Path;
  pictures: Path;
}

export type FsErrorCode = 'not-found' | 'not-dir' | 'exists' | 'full' | 'denied';
const MSG: Record<FsErrorCode, string> = {
  'not-found': 'introuvable',
  'not-dir': 'ce n’est pas un dossier',
  exists: 'existe déjà',
  full: 'le stockage est plein',
  denied: 'accès refusé'
};
export class FsError extends Error {
  constructor(readonly code: FsErrorCode, detail?: string) { super(detail ? `${MSG[code]} (${detail})` : MSG[code]); }
}

/**
 * Tous les accès aux fichiers passent par cette interface.
 * Deux implémentations : navigateur (localStorage) et Tauri (vrais fichiers, limités au dossier personnel).
 * Chaque modification émet « fs:changed » sur le bus.
 */
export interface FileSystem {
  readonly kind: 'browser' | 'tauri';
  /** Où sont les fichiers, en clair (« Local, dans ce navigateur »…). */
  readonly label: string;
  readonly special: Special;
  /** Dossier corbeille visible dans Fichiers, s'il y en a un (navigateur). */
  readonly trash: Path | null;
  places(): Promise<Place[]>;
  stat(p: Path): Promise<Entry | null>;
  list(p: Path): Promise<Entry[]>;
  readText(p: Path): Promise<string>;
  /** URL affichable dans une balise <img>. */
  readImage(p: Path): Promise<string>;
  writeText(p: Path, text: string): Promise<void>;
  /** Enregistre une image fournie en data: URL (PNG). */
  writeImage(p: Path, dataURL: string): Promise<void>;
  mkdir(p: Path): Promise<void>;
  /** Renomme dans le même dossier ; FsError('exists') si le nom est pris. */
  rename(p: Path, name: string): Promise<void>;
  /** Déplace p dans le dossier dir (même nom) ; FsError('exists') si le nom y est pris. */
  move(p: Path, dir: Path): Promise<void>;
  /** Copie p (fichier ou dossier) dans dir ; renvoie le nom de la copie (« nom - Copie » si le nom est pris). */
  copy(p: Path, dir: Path): Promise<string>;
  /** Envoie à la corbeille quand c'est possible ; sinon supprime définitivement. */
  remove(p: Path): Promise<'trash' | 'deleted'>;
  /** Chemins dont le nom contient q (sans casse), au plus limit. */
  search(q: string, limit: number): Promise<Path[]>;
  /** Navigateur seulement : revient au contenu de départ. */
  reset?(): Promise<void>;
}

const IMG = /\.(png|jpe?g|gif|webp|bmp|svg)$/i;
export const isImageName = (n: string): boolean => IMG.test(n);

export const sameOrInside = (p: Path, base: Path): boolean => base.length <= p.length && base.every((s, i) => p[i] === s);
