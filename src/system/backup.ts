/** Sauvegarde : dossiers personnels et réglages dans une archive .zip du dossier « Sauvegardes ». */
import { fs, type Path } from '../fs';
import { readFromZip, zipTo } from '../fs/archive';
import { store } from '../core/store';

export const BACKUP_DIR: Path = ['Sauvegardes'];
const SETTINGS = 'Réglages Lumen OS.json';
const p2 = (n: number) => String(n).padStart(2, '0');

/** Crée la sauvegarde ; renvoie son nom. Les téléchargements n'y sont pas (souvent volumineux et faciles à retrouver). */
export async function backupNow(): Promise<string> {
  const places = (await fs().places()).filter(p => p.path.length && p.label !== 'Téléchargements' && p.path[0] !== BACKUP_DIR[0]);
  const d = new Date();
  const name = `Sauvegarde ${d.getFullYear()}-${p2(d.getMonth() + 1)}-${p2(d.getDate())} ${p2(d.getHours())}.${p2(d.getMinutes())}`;
  const settings = new TextEncoder().encode(JSON.stringify(store.dump(), null, 1));
  return zipTo(BACKUP_DIR, name, places.map(p => [p.path, p.label]), { [SETTINGS]: settings });
}

/** Sauvegardes présentes, la plus récente d'abord. */
export async function listBackups(): Promise<string[]> {
  if (!(await fs().stat(BACKUP_DIR))) return [];
  return (await fs().list(BACKUP_DIR)).filter(e => !e.dir && /^Sauvegarde .*\.zip$/i.test(e.name)).map(e => e.name).sort().reverse();
}

/** Remet les réglages d'une sauvegarde (les fichiers se récupèrent avec « Extraire ici » dans Fichiers). */
export async function restoreSettings(name: string): Promise<void> {
  const b = await readFromZip([...BACKUP_DIR, name], SETTINGS);
  if (!b) throw new Error('cette sauvegarde ne contient pas de réglages');
  const o = JSON.parse(new TextDecoder().decode(b));
  if (!o || typeof o !== 'object') throw new Error('réglages illisibles');
  store.restore(o);
}
