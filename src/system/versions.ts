/** Versions précédentes des documents : `versions.rs` dans la session Lumen OS, copies dans le navigateur sur le site. */
import { inTauri } from '../core/env';
import { fs, type Path } from '../fs';
import { S } from '../settings/state';
import * as demo from './versionsDemo';

/** Un état enregistré ; `id` est sa date (ms). */
export interface Version { id: number; taille: number }
/** Du plus ancien au plus récent ; si `present`, le dernier est l'état actuel. */
export interface Liste { versions: Version[]; present: boolean }
export interface Disparu { chemin: string; version: Version }
export interface Etat { actif: boolean; fichiers: number; versions: number; place: number; partage: boolean }

async function call<T>(cmd: string, args?: Record<string, unknown>): Promise<T> { const { invoke } = await import('@tauri-apps/api/core'); return invoke<T>(cmd, args); }
const j = (p: Path): string => p.join('/');
export const lister = (p: Path): Promise<Liste> => (inTauri() ? call('versions_liste', { path: j(p) }) : demo.lister(p));
export const lire = async (p: Path, id: number): Promise<Uint8Array> => (inTauri() ? new Uint8Array(await call<ArrayBuffer>('versions_lire', { path: j(p), id })) : demo.lire(p, id));
/** Texte d'un PDF ou d'un document de bureau ; null s'il n'y en a pas. */
export const texteDe = (p: Path, id: number): Promise<string | null> => (inTauri() ? call<string>('versions_texte', { path: j(p), id }).catch(() => null) : Promise.resolve(null));
/** Remet cet état à sa place ; renvoie l'état remplacé (null : le fichier n'existait plus). */
export const revenir = (p: Path, id: number): Promise<number | null> => (inTauri() ? call('versions_revenir', { path: j(p), id }) : demo.revenir(p, id));
export async function copier(p: Path, id: number, nom: string): Promise<Path> {
  if (inTauri()) return await call<Path | null>('versions_copie', { path: j(p), id, nom }) ?? [...p.slice(0, -1), nom];
  const d = p.slice(0, -1), i = nom.lastIndexOf('.'), { freeName } = await import('../fs');
  const n = (await fs().stat([...d, nom])) ? await freeName(d, i > 0 ? nom.slice(0, i) : nom, i > 0 ? nom.slice(i) : '') : nom;
  await fs().writeBytes([...d, n], await demo.lire(p, id)); return [...d, n];
}
export const disparus = (d: Path): Promise<Disparu[]> => (inTauri() ? call('versions_disparus', { path: j(d) }) : demo.disparus(d));
export const oublierVersions = (p?: Path): Promise<void> => (inTauri() ? call('versions_oublier', { path: p ? j(p) : null }) : demo.oublier(p));
export const etat = (): Promise<Etat | null> => (inTauri() ? call<Etat | null>('versions_etat').catch(() => null) : demo.etat());
/** Applique le réglage : surveillance en marche ou coupée, et place maximale. */
export const reglerVersions = (): Promise<void> => (inTauri() ? call('versions_regler', { actif: S.versions, go: S.versionsGo }) : demo.regler(S.versions));
