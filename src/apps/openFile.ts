import { node } from '../fs/state';
import { addRecent } from '../fs/recent';
import type { Path } from '../fs/tree';
import { openApp } from '../wm/wm';
import { toast } from '../shell/toast';

/** Ouvre un chemin : dossier dans Fichiers, image dans la Visionneuse, le reste dans le Bloc-notes. */
export function openFile(p: Path): void {
  const n = node(p);
  if (!n) return toast('Fichier introuvable', p.at(-1));
  if (n.t === 'dir') { openApp('files', p); return; }
  addRecent(p);
  openApp(n.t === 'img' ? 'viewer' : 'notes', p);
}
