/** Applications installées sur l'ordinateur (appli de bureau seulement ; liste vide dans un navigateur). */
import { inTauri } from '../core/env';
import { esc } from '../core/dom';

export interface Installed { id: number; name: string }

let cache: { at: number; list: Installed[] } | null = null;
/** Oublie la liste : une appli vient d’être installée ou retirée. */
export const forgetInstalled = (): void => { cache = null; };

export async function installedApps(): Promise<Installed[]> {
  if (!inTauri()) return [];
  if (cache && Date.now() - cache.at < 60_000) return cache.list;
  const { invoke } = await import('@tauri-apps/api/core');
  const list = await invoke<Installed[]>('list_apps').catch(() => []);
  cache = { at: Date.now(), list };
  return list;
}

export async function launchInstalled(id: number): Promise<void> {
  const { invoke } = await import('@tauri-apps/api/core');
  await invoke('launch_app', { id });
}

/** Tuile d'icône générique : initiale du nom, couleur tirée du nom. */
export function letterIco(name: string, s: number): string {
  let h = 0;
  for (const c of name) h = (h * 31 + c.charCodeAt(0)) >>> 0;
  const ch = esc((name.trim()[0] || '?').toUpperCase());
  return `<span class="ico" style="--c:hsl(${h % 360} 45% 48%);width:${s}px;height:${s}px"><svg viewBox="0 0 24 24"><text x="12" y="18.2" text-anchor="middle" font-size="17" font-weight="700" fill="#fff" stroke="none">${ch}</text></svg></span>`;
}
