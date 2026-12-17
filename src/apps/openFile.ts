import { fs, type Path } from '../fs';
import { addRecent } from '../fs/recent';
import { openApp } from '../wm/wm';
import { toast } from '../shell/toast';
import { ask } from '../wm/dialog';
import { errText, exeSupport, openExternal, runExe } from '../system/controls';

/** Extensions ouvertes dans le Bloc-notes ; dans l'appli de bureau, les autres partent vers l'appli par défaut. */
const TEXT = new Set(['txt', 'md', 'markdown', 'json', 'csv', 'tsv', 'log', 'xml', 'yml', 'yaml', 'ini', 'cfg', 'conf', 'toml', 'env',
  'html', 'htm', 'css', 'js', 'mjs', 'ts', 'tsx', 'jsx', 'py', 'rs', 'go', 'c', 'h', 'cpp', 'hpp', 'java', 'kt', 'sh', 'bash', 'zsh', 'ps1', 'bat', 'sql', 'svg', 'srt', 'tex']);
export const isTextName = (n: string): boolean => {
  const i = n.lastIndexOf('.');
  return i < 0 || TEXT.has(n.slice(i + 1).toLowerCase());
};

/** Programme à installer ou lancer (.exe, .msi). */
export const isProgramName = (n: string): boolean => /\.(exe|msi)$/i.test(n);

/** Lance un programme .exe / .msi, après confirmation. Sur le site, explique où il peut tourner. */
export async function runProgram(p: Path): Promise<void> {
  const name = p.at(-1)!;
  if (fs().kind !== 'tauri') return toast('Programme .exe', 'Les programmes .exe s’installent dans Lumen OS installé sur un ordinateur ou une machine virtuelle, pas sur le site.');
  const s = await exeSupport();
  if (!s?.available) return toast('Programme impossible à lancer', s?.reason ?? 'Programmes .exe indisponibles ici.', 'error');
  ask(document.body, `${/\.msi$/i.test(name) ? 'Installer' : 'Lancer'} « ${name} » ? N’ouvrez que des programmes de confiance.`, null, async () => {
    try {
      await runExe(p.join('/'));
      addRecent(p);
      if (s.firstRun) toast('Préparation des programmes .exe', 'Premier lancement : cela prend une minute environ, puis le programme s’ouvre.', null);
      else toast(`Lancement de « ${name} »`, s.native ? undefined : 'La plupart des programmes .exe fonctionnent ici, mais pas tous.', null);
    } catch (e) { toast('Lancement impossible', errText(e), 'error'); }
  });
}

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
  if (isProgramName(p.at(-1)!)) return runProgram(p);
  if (!e.image && fs().kind === 'tauri' && !isTextName(p.at(-1)!)) return openWithSystem(p);
  addRecent(p);
  openApp(e.image ? 'viewer' : 'notes', p);
}
