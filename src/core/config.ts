import { invoke } from '@tauri-apps/api/core';
import { localSnapshot, useFileBackend } from './store';

/** Appli de bureau : les réglages vivent dans app_config_dir/config.json (repris du localStorage la première fois). */
export async function initConfigFile(): Promise<void> {
  let data: Record<string, string> | null = null;
  try {
    const txt = await invoke<string | null>('config_read');
    if (txt) {
      const o = JSON.parse(txt) as Record<string, unknown>;
      data = Object.fromEntries(Object.entries(o).filter((e): e is [string, string] => typeof e[1] === 'string'));
    }
  } catch { /* fichier illisible : on repart du localStorage */ }
  const first = !data;
  const flush = useFileBackend(data ?? localSnapshot(), json => invoke('config_write', { data: json }));
  if (first) flush();
}
