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
export interface Place { path: Path; label: string; /** Clé USB ou disque externe. */ disk?: boolean }

/** Dossiers usuels. */
export interface Special {
  desktop: Path;
  documents: Path;
  pictures: Path;
}

/** Taille (octets, 0 pour un dossier) et date de modification (ms, 0 si inconnue). */
export interface Detail { size: number; mtime: number }

/** Place prise par un élément et ce qu'il contient ; dates en ms, 0 si inconnues. */
export interface Mesure { taille: number; fichiers: number; dossiers: number; cree: number; modifie: number; /** Trop long à compter jusqu'au bout. */ partiel: boolean }

/** Ce qui est déjà copié de l'élément en cours. */
export interface Avance { octets: number; fichiers: number }
/** Copie ou déplacement : nom à l'arrivée, avancement (vrais fichiers seulement) et arrêt (FsError('cancel')). */
export interface Options { nom?: string; avance?: (a: Avance) => void; signal?: AbortSignal; /** Raccourcis ou éléments cachés que le disque d'arrivée n'a pas acceptés. */ laisses?: (n: number) => void }

/** Élément de la corbeille. */
export interface TrashItem {
  id: string;
  name: string;
  /** Dossier d'origine. */
  origin: Path;
  /** Date de suppression (ms). */
  deletedAt: number;
  dir: boolean;
  /** Taille en octets (0 pour un dossier). */
  size: number;
}

/** Corbeille consultable : liste, restauration, suppression définitive. */
export interface TrashBin {
  /** false si le système ne laisse pas lire sa corbeille (macOS). */
  canList(): Promise<boolean>;
  list(): Promise<TrashItem[]>;
  /** Remet les éléments à leur place d'origine (un suffixe « (2) » si le nom est pris, en mode navigateur). */
  restore(ids: string[]): Promise<void>;
  purge(ids: string[]): Promise<void>;
  empty(): Promise<void>;
}

/** Passage d'un document trouvé par son contenu. */
export interface TextHit { path: Path; before: string; hit: string; after: string }

export type FsErrorCode = 'not-found' | 'not-dir' | 'exists' | 'full' | 'denied' | 'invalid' | 'big' | 'cancel';
const MSG: Record<FsErrorCode, string> = {
  'not-found': 'introuvable',
  'not-dir': 'ce n’est pas un dossier',
  exists: 'existe déjà',
  full: 'le stockage est plein',
  denied: 'accès refusé',
  invalid: 'nom non autorisé',
  big: 'fichier trop gros',
  cancel: 'opération annulée'
};
export class FsError extends Error {
  constructor(readonly code: FsErrorCode, detail?: string) { super(detail ? `${MSG[code]} (${detail})` : MSG[code]); }
}

/**
 * Tous les accès aux fichiers passent par cette interface.
 * Deux implémentations : navigateur (IndexedDB) et Tauri (vrais fichiers, limités au dossier personnel et aux disques externes branchés).
 * Chaque modification émet « fs:changed » sur le bus.
 */
export interface FileSystem {
  readonly kind: 'browser' | 'tauri';
  /** Où sont les fichiers, en clair (« Local, dans ce navigateur »…). */
  readonly label: string;
  readonly special: Special;
  /** Dossier corbeille visible dans Fichiers, s'il y en a un (navigateur). */
  readonly trash: Path | null;
  /** Contenu de la corbeille, pour l'appli Corbeille. */
  readonly bin: TrashBin;
  places(): Promise<Place[]>;
  /** Dossiers système utiles, en lecture seule (systeme.ts). */
  readonly systeme?: Place[];
  stat(p: Path): Promise<Entry | null>;
  list(p: Path): Promise<Entry[]>;
  /** Taille et date des éléments d'un dossier, par nom. */
  details(p: Path): Promise<Record<string, Detail>>;
  /** Taille complète, contenu et dates d'un élément. */
  measure(p: Path): Promise<Mesure>;
  readText(p: Path): Promise<string>;
  /** URL affichable dans une balise <img>. */
  readImage(p: Path): Promise<string>;
  writeText(p: Path, text: string): Promise<void>;
  /** Enregistre une image fournie en data: URL (PNG). */
  writeImage(p: Path, dataURL: string): Promise<void>;
  /** Contenu brut d'un fichier (archives, PDF…). */
  readBytes(p: Path): Promise<Uint8Array>;
  /** Écrit un contenu brut (crée ou remplace le fichier). */
  writeBytes(p: Path, data: Uint8Array): Promise<void>;
  /** Adresse lisible par une balise <video> ou <audio> (lecture en continu dans l'appli de bureau). */
  mediaURL(p: Path): Promise<string>;
  /** Libère une adresse donnée par mediaURL. */
  mediaClose(url: string): void;
  mkdir(p: Path): Promise<void>;
  /** Renomme dans le même dossier ; FsError('exists') si le nom est pris. */
  rename(p: Path, name: string): Promise<void>;
  /** Déplace p dans le dossier dir (même nom, ou o.nom) ; FsError('exists') si le nom y est pris. */
  move(p: Path, dir: Path, o?: Options): Promise<void>;
  /** Copie p (fichier ou dossier) dans dir ; renvoie le nom de la copie (« nom - Copie » si le nom, ou o.nom, est pris). */
  copy(p: Path, dir: Path, o?: Options): Promise<string>;
  /** Envoie à la corbeille quand c'est possible ; sinon supprime définitivement. */
  remove(p: Path): Promise<'trash' | 'deleted'>;
  /** Appli : supprime sans corbeille, quand `remove` échoue avec FsError('full') : la corbeille n'a plus la place de rien noter. */
  removeForGood?(p: Path): Promise<void>;
  /** Chemins dont le nom contient q (sans casse), au plus limit ; seulement sous `from` s'il est donné. */
  search(q: string, limit: number, from?: Path): Promise<Path[]>;
  /** Documents dont le texte contient tous les mots de q (3 lettres au moins), avec le passage trouvé. */
  searchText(q: string, limit: number): Promise<TextHit[]>;
  /** Navigateur seulement : revient au contenu de départ. */
  reset?(): Promise<void>;
}

const IMG = /\.(png|jpe?g|gif|webp|bmp|svg)$/i;
export const isImageName = (n: string): boolean => IMG.test(n);

/** Type MIME d'après l'extension (images, sons, vidéos, PDF). */
export const MIME: Record<string, string> = {
  png: 'image/png', jpg: 'image/jpeg', jpeg: 'image/jpeg', gif: 'image/gif', webp: 'image/webp', bmp: 'image/bmp', svg: 'image/svg+xml',
  mp4: 'video/mp4', m4v: 'video/mp4', webm: 'video/webm', ogv: 'video/ogg', mov: 'video/quicktime', mkv: 'video/x-matroska', avi: 'video/x-msvideo',
  mp3: 'audio/mpeg', ogg: 'audio/ogg', oga: 'audio/ogg', opus: 'audio/ogg', wav: 'audio/wav', flac: 'audio/flac', m4a: 'audio/mp4', aac: 'audio/aac',
  pdf: 'application/pdf', zip: 'application/zip'
};
export const mimeOf = (name: string): string => MIME[(name.split('.').pop() || '').toLowerCase()] || 'application/octet-stream';
const MEDIA = /\.(mp4|m4v|webm|ogv|mov|mkv|avi|mp3|ogg|oga|opus|wav|flac|m4a|aac)$/i;
export const isMediaName = (n: string): boolean => MEDIA.test(n);
export const isAudioName = (n: string): boolean => /^audio\//.test(mimeOf(n));

/** Octets ↔ base64 (sans limite de taille de pile). */
export function bytesToB64(bytes: Uint8Array): string {
  let bin = '';
  for (let i = 0; i < bytes.length; i += 0x8000) bin += String.fromCharCode(...bytes.subarray(i, i + 0x8000));
  return btoa(bin);
}
export function b64ToBytes(b64: string): Uint8Array {
  const bin = atob(b64), out = new Uint8Array(bin.length);
  for (let i = 0; i < bin.length; i++) out[i] = bin.charCodeAt(i);
  return out;
}

export const sameOrInside = (p: Path, base: Path): boolean => base.length <= p.length && base.every((s, i) => p[i] === s);
