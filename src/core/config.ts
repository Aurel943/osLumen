import { invoke } from '@tauri-apps/api/core';
import { emit } from './bus';
import { localSnapshot, useFileBackend } from './store';

const dire = (e: unknown): void => emit('stockage', String((e as Error)?.message ?? e));

/** Appli de bureau : les réglages vivent dans app_config_dir/config.json (repris du localStorage la première fois). */
export async function initConfigFile(): Promise<void> {
  let data: Record<string, string> | null = null;
  try {
    const txt = await invoke<string | null>('config_read');
    if (txt) {
      const o = JSON.parse(txt) as Record<string, unknown>;
      data = Object.fromEntries(Object.entries(o).filter((e): e is [string, string] => typeof e[1] === 'string'));
    }
  } catch (e) {
    // Fichier présent que le disque ne donne pas : continuer avec des réglages vides les écraserait. Rien n'est écrit.
    console.error('Réglages illisibles :', e);
    useFileBackend(localSnapshot(), async () => { throw e; }, dire);
    return;
  }
  const first = !data;
  const flush = useFileBackend(data ?? localSnapshot(), json => invoke('config_write', { data: json }), dire);
  if (first) flush();
}
