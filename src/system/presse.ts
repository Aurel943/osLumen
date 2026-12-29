/**
 * Presse-papiers partagé avec les autres applis (src-tauri/src/presse.rs). Dans la session Lumen OS, chaque changement
 * arrive par l'événement « presse » du bus. Sur le site, un navigateur ne le permet pas : tout reste dans Lumen.
 */
import { emit } from '../core/bus';
import { inTauri } from '../core/env';
import type { Path } from '../fs/types';

/** Contenu du presse-papiers changé par une autre appli, le Navigateur ou un champ de Lumen. */
export type Presse = { genre: 'texte'; texte: string } | { genre: 'fichiers'; chemins: string[]; couper: boolean; /** Éléments que Lumen ne peut pas ouvrir. */ ailleurs: number } | { genre: 'autre' };

/** Annonces de Lumen en cours : ce qui arrive entre-temps est déjà dépassé. */
let annonces = 0;
export function recevoir(p: Presse): void { if (!annonces) emit('presse', p); }

async function dire(cmd: string, args?: Record<string, unknown>): Promise<void> {
  if (!inTauri()) return;
  annonces++;
  try { await (await import('@tauri-apps/api/core')).invoke(cmd, args); }
  catch { /* pas de presse-papiers partagé : copier et coller marchent quand même dans Lumen */ }
  finally { annonces--; }
}
/** Annonce des fichiers copiés ou coupés dans Lumen aux autres applis. */
export const publier = (l: Path[], couper: boolean): Promise<void> => dire('presse_fichiers', { chemins: l.map(p => p.join('/')), couper });
/** Des fichiers coupés viennent d'être collés : il n'y a plus rien à coller. */
export const vider = (): Promise<void> => dire('presse_vider');

/** Copie un mot de passe sans qu'il entre dans un historique, et l'efface après `secondes` ; faux si ce n'est pas possible ici. */
export async function copierSecret(texte: string, secondes: number): Promise<boolean> {
  if (!inTauri()) return false;
  const { invoke } = await import('@tauri-apps/api/core');
  return invoke('presse_secret', { texte, secondes }).then(() => true, () => false);
}

/** Tous les textes copiés arrivent par l'événement « presse », ceux de Lumen compris. */
let suivi = false;
export const presseSuivie = (): boolean => suivi;

export async function initPresse(): Promise<void> {
  if (!inTauri()) return;
  const [{ invoke }, { listen }] = await Promise.all([import('@tauri-apps/api/core'), import('@tauri-apps/api/event')]);
  await listen<Presse>('lumen:presse', e => recevoir(e.payload));
  suivi = await invoke('presse_suivre').then(() => true, () => false /* hors de la session Lumen OS */);
}
