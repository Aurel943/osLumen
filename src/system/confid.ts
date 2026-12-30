/** Journal de confidentialité : caméra, micro et Internet, appli par appli (`confid.rs` ; exemple imaginaire sur le site). */
import { emit } from '../core/bus';
import { inTauri } from '../core/env';
import { S } from '../settings/state';
import { appliDeClasse, appliInstallee, installedApps } from './launcher';
import * as demo from './confidDemo';

export type Quoi = 'camera' | 'micro' | 'reseau';
/** `app` : appli installée, « lumen », ou « exe:programme » quand on ne la reconnaît pas. */
export interface Usage { app: string; quoi: Quoi; debut: number; fin: number; /** En ce moment. */ vif: boolean }
export interface Vue { journal: Usage[]; coupes: Record<string, Quoi[]>; /** Applis en fenêtre protégée, et dossiers permis à chacune. */ protegees: Record<string, string[]>; camera_coupee: boolean; camera: boolean }
export const QUOI: Record<Quoi, string> = { camera: 'Caméra', micro: 'Micro', reseau: 'Internet' };

/** Dernier état connu ; null hors de la session Lumen OS. */
export let CONFID: Vue | null = null;
async function call<T>(cmd: string, args?: Record<string, unknown>): Promise<T> { const { invoke } = await import('@tauri-apps/api/core'); return invoke<T>(cmd, args); }
export async function lireConfid(): Promise<Vue | null> {
  const v = inTauri() ? await call<Vue | null>('confid_etat').catch(() => null) : demo.vue();
  if (v) for (const u of v.journal) u.app = connue(u.app);
  if (JSON.stringify(v) !== JSON.stringify(CONFID)) { CONFID = v; emit('confid'); }
  return v;
}
/** Un programme dont on connaît l'appli prend son nom (lancée depuis un terminal, par exemple). */
const connue = (a: string): string => (a.startsWith('exe:') ? appliDeClasse(a.slice(4))?.cle ?? a : a);
export const nomConfid = (a: string): string => (a === 'lumen' ? 'Lumen OS' : a.startsWith('exe:') ? a.slice(4) : appliInstallee(a)?.name ?? demo.NOMS[a] ?? a);
/** Lumen ne peut couper Internet et la caméra qu'aux applis qu'il ouvre lui-même. */
export const isolable = (a: string): boolean => a !== 'lumen' && !a.startsWith('exe:');
export async function couper(app: string, quoi: Quoi, coupe: boolean): Promise<void> {
  if (inTauri()) await call('confid_couper', { app, quoi, coupe }); else demo.couper(app, quoi, coupe);
  await lireConfid();
}
/** Fenêtre protégée : dossiers permis (chemins depuis le dossier personnel), ou null pour ne plus protéger l'appli. */
export async function proteger(cle: string, dossiers: string[] | null): Promise<void> {
  if (inTauri()) await call('confid_proteger', { cle, dossiers }); else demo.proteger(cle, dossiers);
  await lireConfid();
}
/** Applis qui peuvent s'ouvrir en fenêtre protégée. */
export const protegeables = async (): Promise<[string, string][]> => inTauri()
  ? (await installedApps().catch(() => [])).filter(a => a.protegeable).map(a => [a.cle, a.name]) : Object.entries(demo.NOMS);
export async function effacerConfid(): Promise<void> { if (inTauri()) await call('confid_effacer'); else demo.effacer(); await lireConfid(); }
export async function reglerConfid(): Promise<void> { if (inTauri()) await call('confid_regler', { actif: S.confid }); await lireConfid(); }
/** Caméra et micro utilisés en ce moment. */
export const enCours = (v = CONFID): Usage[] => v?.journal.filter(u => u.vif && u.quoi !== 'reseau') ?? [];
export async function initConfid(): Promise<void> {
  if (inTauri()) { const { listen } = await import('@tauri-apps/api/event'); await listen('confid', () => void lireConfid()); }
  await reglerConfid();
}
