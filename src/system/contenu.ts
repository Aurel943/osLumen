/** Recherche dans le contenu des documents : copie de leur texte tenue à jour en arrière-plan (contenu.rs, appli de bureau). */
import { on } from '../core/bus';
import { inTauri } from '../core/env';
import { S, Q } from '../settings/state';
import { isLive } from './controls';
import { lastInfo } from './live';

/** Relit les documents qui ont changé, ou efface tout si la recherche est coupée. */
export async function majContenu(): Promise<void> {
  if (!inTauri()) return;
  const { invoke } = await import('@tauri-apps/api/core');
  await invoke('contenu_indexer', { actif: S.contenu }).catch(() => { /* disque plein : la recherche par nom reste */ });
}

export async function initContenu(): Promise<void> {
  // Mode essai : les fichiers sont en mémoire, rien d'utile à chercher.
  if (!inTauri() || await isLive()) return;
  let t = 0;
  // Économiseur sur batterie : la lecture attend. Branché, elle ne coûte rien.
  const attendre = () => { const b = lastInfo()?.battery; return Q.eco && !!b && !b.charging; };
  const bientot = (ms: number) => { clearTimeout(t); t = window.setTimeout(() => { if (attendre()) bientot(10 * 60_000); else void majContenu(); }, ms); };
  bientot(60_000);
  on('fs:changed', () => bientot(20_000));
  // Fichiers enregistrés par d'autres applis.
  setInterval(() => { if (!attendre()) void majContenu(); }, 15 * 60_000);
}
