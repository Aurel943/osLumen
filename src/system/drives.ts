/**
 * Clés USB et disques externes (appli de bureau sous Linux) : suivi des branchements, ouverture et éjection.
 * Ailleurs, la liste reste vide : c'est le système de l'ordinateur qui gère ses disques.
 */
import { emit } from '../core/bus';
import { inTauri } from '../core/env';
import { roots } from '../fs/disks';
import { toast } from '../shell/toast';
import { isLocked } from '../shell/session';
import { openApp } from '../wm/wm';
import { errText, isSession } from './controls';
import { scanDrive } from './security';

export interface Drive { id: string; disk: string; name: string; size: number; free: number | null; mount: string | null; seg: string | null; usable: boolean; encrypted: boolean }

/** Disques externes branchés. */
export let DRIVES: Drive[] = [];
/** Déjà vus depuis leur branchement : un disque éjecté ou fermé n'est pas rouvert tout seul. */
const seen = new Set<string>();
let sig = '', first = true, session = false, busy = false;

async function invoke<T>(cmd: string, args?: Record<string, unknown>): Promise<T> {
  const { invoke } = await import('@tauri-apps/api/core');
  return invoke<T>(cmd, args);
}

/** Enregistre la liste ; prévient les fenêtres si un disque est apparu, a disparu, ou s'est ouvert ou fermé. */
export function setDrives(v: Drive[]): void {
  DRIVES = v;
  roots.clear();
  for (const d of v) if (d.seg && d.mount) roots.set(d.seg, d.mount);
  const s = JSON.stringify(v.map(d => [d.id, d.name, d.mount]));
  if (s !== sig) { sig = s; emit('fs:changed'); }
}

async function poll(): Promise<void> {
  if (busy) return;
  const v = await invoke<Drive[]>('drives').catch(() => null);
  if (!v || busy) return;
  setDrives(v);
  for (const id of [...seen]) if (!v.some(d => d.id === id)) seen.delete(id);
  // Écran verrouillé : rien ne s'ouvre avant le déverrouillage.
  if (isLocked()) return;
  const fresh = v.filter(d => !seen.has(d.id));
  fresh.forEach(d => seen.add(d.id));
  for (const d of fresh) {
    if (d.encrypted) { if (!first) toast('Disque chiffré', `« ${d.name} » ne peut pas être ouvert ici.`); continue; }
    // Hors de la session Lumen OS, le bureau de l'ordinateur ouvre lui-même les disques.
    const seg = d.seg ?? (session ? await openDrive(d).catch(() => null) : null);
    if (seg && !first && session) void scanDrive(seg);
    if (seg && !first) toast('Disque branché', `« ${d.name} » : cliquez pour voir ses fichiers.`, 'notif', () => openApp('files', [seg]));
  }
  first = false;
}

/** Ouvre un disque ; renvoie le premier élément de ses chemins. */
export async function openDrive(d: Drive): Promise<string> {
  const o = await invoke<Drive>('drive_mount', { id: d.id });
  setDrives(DRIVES.map(x => (x.id === o.id ? { ...x, ...o } : x)));
  return o.seg!;
}

/** Éjecte le disque entier : il peut ensuite être débranché. */
export async function ejectDrive(d: Drive): Promise<void> {
  busy = true;
  toast('Éjection en cours…', `« ${d.name} » : ne débranchez pas encore.`, null);
  try {
    await invoke('drive_eject', { id: d.id });
    setDrives(DRIVES.filter(x => x.disk !== d.disk));
    toast('Disque éjecté', `Vous pouvez débrancher « ${d.name} ».`);
  } catch (e) { toast('Éjection impossible', errText(e), 'error'); }
  finally { busy = false; }
}

export async function initDrives(): Promise<void> {
  if (!inTauri()) return;
  session = await isSession();
  await poll();
  setInterval(poll, 3000);
}
