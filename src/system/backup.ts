/**
 * Sauvegarde : dossiers personnels et réglages dans une archive .zip du dossier « Sauvegardes », sur l'ordinateur
 * ou sur une clé USB. Dans l'appli, l'archive est écrite au fil de l'eau par le programme (gros dossiers compris) ;
 * sur le site, elle est faite en mémoire. La restauration ne remplace jamais un fichier existant.
 */
import { fs, type Path } from '../fs';
import { readFromZip, safeParts, zipTo } from '../fs/archive';
import { store } from '../core/store';
import { emit } from '../core/bus';
import { S } from '../settings/state';
import { annonce, toast, urgent } from '../shell/toast';
import { openApp } from '../wm/wm';
import { DRIVES } from './drives';
import { errText, isLive } from './controls';
import { backupDue } from './regles';

export const BACKUP_DIR: Path = ['Sauvegardes'];
/** Archives de Lumen : .zip, ou .lumensav quand elles sont chiffrées. */
export const sansExt = (n: string) => n.replace(/\.(zip|lumensav)$/i, '');
const SETTINGS = 'Réglages Lumen OS.json';
const p2 = (n: number) => String(n).padStart(2, '0');

async function invoke<T>(cmd: string, args: Record<string, unknown>): Promise<T> {
  const { invoke } = await import('@tauri-apps/api/core');
  return invoke<T>(cmd, args);
}

/** Dossiers sauvegardés, avec leur nom dans l'archive. Pas les téléchargements (volumineux et faciles à retrouver). */
const dossiers = async () => (await fs().places()).filter(p => p.path.length && !p.disk && p.label !== 'Téléchargements' && p.path[0] !== BACKUP_DIR[0]);

/** Crée la sauvegarde ; renvoie son chemin. `disk` : premier élément des chemins d'un disque externe. */
export async function backupNow(disk = '', auto = false): Promise<Path> {
  const places = await dossiers(), d = new Date();
  const name = `Sauvegarde ${auto ? 'auto ' : ''}${d.getFullYear()}-${p2(d.getMonth() + 1)}-${p2(d.getDate())} ${p2(d.getHours())}.${p2(d.getMinutes())}`;
  const settings = JSON.stringify(store.dump(), null, 1);
  if (fs().kind !== 'tauri') return [...BACKUP_DIR, await zipTo(BACKUP_DIR, name, places.map(p => [p.path, p.label]), { [SETTINGS]: new TextEncoder().encode(settings) })];
  const m = await invoke<{ name: string; skipped: number }>('backup_create', { name, items: places.map(p => ({ path: p.path.join('/'), label: p.label })), settings, disk: disk || null, auto });
  emit('fs:changed');
  if (m.skipped) toast('Sauvegarde incomplète', `${m.skipped} fichier${m.skipped > 1 ? 's' : ''} impossible${m.skipped > 1 ? 's' : ''} à lire, laissé${m.skipped > 1 ? 's' : ''} de côté.`);
  return [...(disk ? [disk] : []), ...BACKUP_DIR, m.name];
}

export interface Backup { path: Path; /** Nom sans extension. */ name: string; /** Disque externe, ou vide. */ on: string }
/** Sauvegardes présentes sur l'ordinateur et les disques branchés, la plus récente d'abord. */
export async function listBackups(): Promise<Backup[]> {
  const dirs: [Path, string][] = [[BACKUP_DIR, ''], ...DRIVES.filter(d => d.seg).map((d): [Path, string] => [[d.seg!, ...BACKUP_DIR], d.name])];
  const all = await Promise.all(dirs.map(async ([dir, on]) => (await fs().stat(dir)) ? (await fs().list(dir).catch(() => []))
    .filter(e => !e.dir && /^Sauvegarde .*\.(zip|lumensav)$/i.test(e.name)).map((e): Backup => ({ path: [...dir, e.name], name: sansExt(e.name), on })) : []));
  const date = (b: Backup) => b.name.replace(/^Sauvegarde (auto )?/, '');
  return all.flat().sort((a, b) => date(b).localeCompare(date(a)));
}

/** Appli : les prochaines sauvegardes sont chiffrées. */
export const isEncrypted = (): Promise<boolean> => (fs().kind === 'tauri' ? invoke<boolean>('backup_chiffree', {}).catch(() => false) : Promise.resolve(false));
/** Choisit le mot de passe des prochaines sauvegardes ; null : plus de chiffrement. */
export const setBackupPassword = (mdp: string | null): Promise<void> => invoke('backup_mot_de_passe', { mdp });
/** La sauvegarde vient d'un autre ordinateur, ou d'un autre mot de passe : il faut le taper. */
export const needsPassword = (e: unknown): boolean => /mot de passe demandé/.test(errText(e));

/** Remet les réglages d'une sauvegarde. */
export async function restoreSettings(p: Path, mdp?: string): Promise<void> {
  let t: string;
  if (fs().kind === 'tauri') t = await invoke<string>('backup_settings', { path: p.join('/'), mdp: mdp ?? null });
  else {
    const b = await readFromZip(p, SETTINGS);
    if (!b) throw new Error('cette sauvegarde ne contient pas de réglages');
    t = new TextDecoder().decode(b);
  }
  const o = JSON.parse(t);
  if (!o || typeof o !== 'object') throw new Error('réglages illisibles');
  store.restore(o);
}

export interface Restored { added: number; same: number; beside: number; failed: number }
/** Remet les fichiers à leur place ; un fichier qui a changé depuis est remis à côté, avec « (sauvegarde) ». */
export async function restoreFiles(p: Path, mdp?: string): Promise<Restored> {
  const places = await dossiers();
  if (fs().kind === 'tauri') {
    const r = await invoke<Restored>('backup_restore', { path: p.join('/'), items: places.map(x => ({ path: x.path.join('/'), label: x.label })), mdp: mdp ?? null });
    emit('fs:changed');
    return r;
  }
  const { unzipSync } = await import('fflate');
  const files = unzipSync(await fs().readBytes(p)), r: Restored = { added: 0, same: 0, beside: 0, failed: 0 };
  const equal = async (to: Path, b: Uint8Array) => { const c = await fs().readBytes(to); return c.length === b.length && c.every((x, i) => x === b[i]); };
  const ensure = async (d: Path) => { for (let i = 1; i <= d.length; i++) if (!(await fs().stat(d.slice(0, i)))) await fs().mkdir(d.slice(0, i)); };
  for (const [name, b] of Object.entries(files)) {
    const parts = safeParts(name), base = parts && places.find(x => x.label === parts[0]);
    if (!base) continue;
    try {
      let to = [...base.path, ...parts.slice(1)];
      if (name.endsWith('/')) { await ensure(to); continue; }
      await ensure(to.slice(0, -1));
      const m = /^(.*?)(\.[^.]*)?$/.exec(to.at(-1)!)!, dir = to.slice(0, -1);
      let k = 0;
      for (; await fs().stat(to); k++) {
        if (await equal(to, b)) break;
        to = [...dir, `${m[1]} (sauvegarde${k ? ' ' + (k + 1) : ''})${m[2] ?? ''}`];
      }
      if (await fs().stat(to)) { r.same++; continue; }
      await fs().writeBytes(to, b);
      if (k) r.beside++; else r.added++;
    } catch { r.failed++; }
  }
  return r;
}

/** Bilan d'une restauration, en une phrase. */
export function restoredText(r: Restored): string {
  const s = (k: number) => (k > 1 ? 's' : '');
  const l = [
    r.added && `${r.added} fichier${s(r.added)} remis à ${r.added > 1 ? 'leur' : 'sa'} place`,
    r.beside && `${r.beside} remis à côté de votre version actuelle, avec « (sauvegarde) »`,
    r.same && `${r.same} déjà identique${s(r.same)}`,
    r.failed && `${r.failed} impossible${s(r.failed)} à remettre`
  ].filter(Boolean);
  return l.length ? l.join(', ') + '.' : 'Cette sauvegarde ne contient aucun fichier.';
}

/** Site : enregistre la sauvegarde sur l'appareil (dossier de téléchargement du navigateur). */
export async function downloadBackup(p: Path): Promise<void> {
  const u = URL.createObjectURL(new Blob([await fs().readBytes(p) as Uint8Array<ArrayBuffer>], { type: 'application/zip' })), a = document.createElement('a');
  a.href = u; a.download = p.at(-1)!; a.click();
  setTimeout(() => URL.revokeObjectURL(u), 60_000);
}
/** Site : ajoute une sauvegarde gardée sur l'appareil ; renvoie son chemin. */
export async function importBackup(f: File): Promise<Path> {
  if (!/\.zip$/i.test(f.name)) throw new Error('choisissez une archive .zip');
  if (!(await fs().stat(BACKUP_DIR))) await fs().mkdir(BACKUP_DIR);
  const p = [...BACKUP_DIR, f.name];
  if (!(await fs().stat(p))) await fs().writeBytes(p, new Uint8Array(await f.arrayBuffer()));
  return p;
}

// ---------------------------------------------------------------- Sauvegarde automatique (appli de bureau)

interface Auto { last: number; name?: string; warned?: number }
export const lastAuto = (): Auto => store.get<Auto>('backup', { last: 0 });

let busy = false;
async function auto(): Promise<void> {
  const a = lastAuto(), now = Date.now();
  if (busy || !backupDue(a.last, S.backupEvery, now)) return;
  const day = 86_400_000, warn = (t: string, b: string) => { if (now - (a.warned ?? 0) > day) { store.set('backup', { ...a, warned: now }); annonce('Sauvegarde', t, b, () => openApp('settings', 'donnees')); } };
  // Clé USB choisie mais pas branchée : la sauvegarde se fait dès qu'elle l'est ; un rappel après deux jours de retard.
  if (S.backupDisk && !DRIVES.some(d => d.seg === S.backupDisk)) {
    if (a.last && now - a.last > (S.backupEvery === 'day' ? 3 : 9) * day) warn('Sauvegarde en retard', `Branchez « ${S.backupDisk.replace(/^disque:/, '')} » pour sauvegarder vos fichiers.`);
    return;
  }
  busy = true;
  try {
    const p = await backupNow(S.backupDisk, true);
    store.set('backup', { last: Date.now(), name: p.at(-1) });
    toast('Sauvegarde automatique terminée', sansExt(p.at(-1)!), null);
  } catch (e) { if (now - (a.warned ?? 0) > day) { store.set('backup', { ...a, warned: now }); urgent('Sauvegarde automatique impossible', errText(e), 'notif', () => openApp('settings', 'donnees')); } }
  finally { busy = false; }
}

export async function initBackup(): Promise<void> {
  if (fs().kind !== 'tauri' || await isLive()) return;
  setTimeout(() => void auto(), 90_000);
  setInterval(() => void auto(), 5 * 60_000);
}
