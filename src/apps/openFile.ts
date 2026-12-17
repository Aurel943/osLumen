import { fs, type Path } from '../fs';
import { addRecent } from '../fs/recent';
import { openApp } from '../wm/wm';
import { toast } from '../shell/toast';
import { errText, openExternal } from '../system/controls';

/** Extensions ouvertes dans le Bloc-notes ; dans l'appli de bureau, les autres partent vers l'appli par défaut. */
const TEXT = new Set(['txt', 'md', 'markdown', 'json', 'csv', 'tsv', 'log', 'xml', 'yml', 'yaml', 'ini', 'cfg', 'conf', 'toml', 'env',
  'html', 'htm', 'css', 'js', 'mjs', 'ts', 'tsx', 'jsx', 'py', 'rs', 'go', 'c', 'h', 'cpp', 'hpp', 'java', 'kt', 'sh', 'bash', 'zsh', 'ps1', 'bat', 'sql', 'svg', 'srt', 'tex']);
export const isTextName = (n: string): boolean => {
  const i = n.lastIndexOf('.');
  return i < 0 || TEXT.has(n.slice(i + 1).toLowerCase());
};

/** Ouvre un fichier avec l'appli par défaut de l'ordinateur (appli de bureau seulement). */
export async function openWithSystem(p: Path): Promise<void> {
  try { await openExternal(p.join('/')); addRecent(p); }
  catch (e) { toast('Ouverture impossible', errText(e), 'error'); }
}

/** Ouvre un chemin : dossier dans Fichiers, image dans la Visionneuse, texte dans le Bloc-notes, le reste avec l'appli de l'ordinateur. */
export async function openFile(p: Path): Promise<void> {
  const e = await fs().stat(p);
  if (!e) return toast('Fichier introuvable', p.at(-1), 'error');
  if (e.dir) { openApp('files', p); return; }
  if (!e.image && fs().kind === 'tauri' && !isTextName(p.at(-1)!)) return openWithSystem(p);
  addRecent(p);
  openApp(e.image ? 'viewer' : 'notes', p);
}
