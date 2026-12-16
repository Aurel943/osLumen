import { fs, type Path } from '../fs';
import { addRecent } from '../fs/recent';
import { openApp } from '../wm/wm';
import { toast } from '../shell/toast';

/** Ouvre un chemin : dossier dans Fichiers, image dans la Visionneuse, le reste dans le Bloc-notes. */
export async function openFile(p: Path): Promise<void> {
  const e = await fs().stat(p);
  if (!e) return toast('Fichier introuvable', p.at(-1));
  if (e.dir) { openApp('files', p); return; }
  addRecent(p);
  openApp(e.image ? 'viewer' : 'notes', p);
}
