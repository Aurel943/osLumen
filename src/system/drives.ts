/**
 * Clés USB et disques externes (appli de bureau sous Linux) : suivi des branchements, ouverture et éjection.
 * Ailleurs, la liste reste vide : c'est le système de l'ordinateur qui gère ses disques.
 */
import { emit, on } from '../core/bus';
import { inTauri } from '../core/env';
import { nets, roots } from '../fs/disks';
import { annonce, toast } from '../shell/toast';
import { isLocked } from '../shell/session';
import { openApp } from '../wm/wm';
import { errText, isSession } from './controls';
import { scanDrive } from './security';

export interface Drive { id: string; disk: string; name: string; size: number; free: number | null; mount: string | null; seg: string | null; usable: boolean; encrypted: boolean; /** Dossier partagé du réseau, et nom utilisé pour s'y connecter. */ net?: boolean; user?: string; /** Téléphone ou appareil photo branché en USB. */ tel?: boolean }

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
  nets.clear();
  for (const d of v) if (d.seg && d.mount) { roots.set(d.seg, d.mount); if (d.net) nets.add(d.seg); }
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
  const fresh = v.filter(d => (!d.net || d.tel) && !seen.has(d.id));
  fresh.forEach(d => seen.add(d.id));
  for (const d of fresh) {
    if (d.tel) {
      if (!first) annonce('Clés USB et disques', 'Téléphone branché', `« ${d.name} » : déverrouillez-le, puis cliquez ici pour voir ses photos et ses fichiers.`, () => { openTel(d).then(s => openApp('files', [s]), e => toast('Téléphone fermé', errText(e), 'error')); });
      continue;
    }
    if (!d.usable && !d.encrypted) { if (!first) annonce('Clés USB et disques', 'Disque non formaté', `« ${d.name} » est vide : cliquez pour le préparer.`, () => { void import('../apps/formater').then(m => m.formater(document.body, d)); }); continue; }
    if (d.encrypted) { if (!first) annonce('Clés USB et disques', 'Disque chiffré', `« ${d.name} » ne peut pas être ouvert ici.`); continue; }
    // Hors de la session Lumen OS, le bureau de l'ordinateur ouvre lui-même les disques.
    const seg = d.seg ?? (session ? await openDrive(d).catch(() => null) : null);
    if (seg && !first && session) void scanDrive(seg);
    if (seg && !first) annonce('Clés USB et disques', 'Disque branché', `« ${d.name} » : cliquez pour voir ses fichiers.`, () => openApp('files', [seg]));
  }
  first = false;
}

/** Ouvre un disque ; renvoie le premier élément de ses chemins. */
export async function openDrive(d: Drive): Promise<string> {
  const o = await invoke<Drive>('drive_mount', { id: d.id });
  setDrives(DRIVES.map(x => (x.id === o.id ? { ...x, ...o } : x)));
  return o.seg!;
}

/** Ouvre un téléphone branché en USB ; renvoie le premier élément de ses chemins. */
export async function openTel(d: Drive): Promise<string> {
  const o = await invoke<Drive>('tel_ouvrir', { id: d.id });
  setDrives(DRIVES.map(x => (x.id === o.id ? o : x)));
  return o.seg!;
}
export async function closeTel(d: Drive): Promise<void> {
  busy = true;
  try { await invoke('tel_fermer', { id: d.id }); setDrives(DRIVES.map(x => (x.id === d.id ? { ...x, mount: null, seg: null } : x))); toast('Téléphone fermé', `Vous pouvez débrancher « ${d.name} ».`); }
  catch (e) { toast('Fermeture impossible', errText(e), 'error'); } finally { busy = false; }
}
/** Efface tout le disque et le prépare ; renvoie le disque neuf, ouvert. */
export async function formatDrive(d: Drive, nom: string, genre: string): Promise<Drive> {
  busy = true;
  try {
    const n = await invoke<Drive>('drive_format', { id: d.id, nom, genre });
    seen.add(n.id);
    setDrives([...DRIVES.filter(x => x.disk !== d.disk), n]);
    return n;
  } finally { busy = false; }
}

/** Ouvre un partage du réseau (« nas/photos »), ou liste ceux d'un serveur (« nas »). Erreurs « besoin » et « refus » : voir `partages_cmd.rs`. */
export async function connectShare(address: string, user = '', password: string | null = null, keep = false): Promise<{ drive: Drive | null; shares: string[] }> {
  const r = await invoke<{ drive: Drive | null; shares: string[] }>('share_connect', { address, user, password, keep });
  if (r.drive) setDrives([...DRIVES.filter(d => d.id !== r.drive!.id), r.drive]);
  return r;
}
export const discoverShares = (): Promise<string[]> => invoke<string[]>('share_discover');
/** Ferme un partage, et l'oublie si demandé. */
export async function disconnectShare(d: Drive, forget: boolean): Promise<void> {
  busy = true;
  try {
    await invoke('share_disconnect', { id: d.id, forget });
    setDrives(forget ? DRIVES.filter(x => x.id !== d.id) : DRIVES.map(x => (x.id === d.id ? { ...x, mount: null, seg: null } : x)));
  } finally { busy = false; }
}
/** « smb://nas/Photos%20de%20famille » → « nas/Photos de famille ». */
export const shareAddress = (d: Drive): string => decodeURIComponent(d.id.replace(/^smb:\/\//, ''));

/** Coffre ouvert (session déverrouillée) : les partages retenus se rouvrent en silence, une fois. */
let reopened = false;
async function reopen(): Promise<void> {
  if (reopened) return;
  reopened = true;
  for (const d of DRIVES.filter(x => x.net && !x.tel && !x.mount)) await connectShare(shareAddress(d), d.user).catch(() => { /* serveur éteint : un clic dans Fichiers réessaiera */ });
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
  on('vault', () => { void reopen(); });
}
