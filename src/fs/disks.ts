/** Disques externes : un chemin qui commence par « disque:NOM » est sur une clé USB ou un disque branché, pas dans le dossier personnel. */
import type { Path } from './types';

export const DISK = 'disque:';
/** Disques montés : premier élément du chemin → dossier de montage. */
export const roots = new Map<string, string>();
/** Parmi eux, les dossiers partagés du réseau : pas de corbeille, une suppression y est définitive. */
export const nets = new Set<string>();

export const onNet = (p: Path): boolean => nets.has(p[0] ?? '');
export const onDisk = (p: Path): boolean => !!p[0]?.startsWith(DISK);
/** Même disque (ou dossier personnel des deux côtés) : un déplacement y est immédiat. */
export const sameDisk = (a: Path, b: Path): boolean => (onDisk(a) ? a[0] : '') === (onDisk(b) ? b[0] : '');
/** Nom affiché d'un élément de chemin. */
export const segLabel = (s: string): string => (s.startsWith(DISK) ? s.slice(DISK.length) : s);
/** Chemin lisible : « Documents / Projets ». */
export const showPath = (p: Path): string => p.map(segLabel).join(' / ');
