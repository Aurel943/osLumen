/** Disques externes : un chemin qui commence par « disque:NOM » est sur une clé USB ou un disque branché, pas dans le dossier personnel. */
import type { Path } from './types';

export const DISK = 'disque:';
/** Dossiers système, en lecture seule (systeme.ts) : « systeme: », puis le vrai chemin depuis « / ». */
export const SYS = 'systeme:';
export const onSystem = (p: Path): boolean => p[0] === SYS;
/** Disques montés : premier élément du chemin → dossier de montage. */
export const roots = new Map<string, string>();
/** Parmi eux, les dossiers partagés du réseau : pas de corbeille, une suppression y est définitive. */
export const nets = new Set<string>();

export const onNet = (p: Path): boolean => nets.has(p[0] ?? '');
export const onDisk = (p: Path): boolean => !!p[0]?.startsWith(DISK);
/** Disque, système, ou '' pour le dossier personnel. */
export const racineDe = (p: Path): string => (onDisk(p) || onSystem(p) ? p[0] : '');
/** Même disque (ou dossier personnel des deux côtés) : un déplacement y est immédiat. */
export const sameDisk = (a: Path, b: Path): boolean => racineDe(a) === racineDe(b);
/** Nom affiché d'un élément de chemin. */
export const segLabel = (s: string): string => (s === SYS ? 'Système' : s.startsWith(DISK) ? s.slice(DISK.length) : s);
/** Chemin lisible : « Documents / Projets ». */
export const showPath = (p: Path): string => p.map(segLabel).join(' / ');
