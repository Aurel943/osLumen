/**
 * Informations système. Appli de bureau : vraies mesures (commande Rust system_info).
 * Navigateur : ce que le navigateur veut bien dire (batterie, réseau, cœurs, mémoire de l'appareil…).
 */
import { inTauri } from '../core/env';

export interface Battery { level: number; charging: boolean }
export interface Proc {
  pid: number; name: string; cpu: number; mem: number;
  /** Arrêtable depuis le Moniteur (même utilisateur, ni Lumen OS ni un de ses parents). */
  killable: boolean;
}

/** Demande l'arrêt d'un processus de l'ordinateur (appli de bureau seulement). */
export async function killProcess(p: Pick<Proc, 'pid' | 'name'>): Promise<void> {
  const { invoke } = await import('@tauri-apps/api/core');
  await invoke('kill_process', { pid: p.pid, name: p.name }).catch(e => { throw new Error(String(e)); });
}
export interface SysInfo {
  source: 'système' | 'navigateur';
  os: string;
  host: string;
  cpuName: string;
  cores: number;
  /** Usage du processeur en %, ou null si inconnu. Navigateur : charge de l'onglet. */
  cpu: number | null;
  memTotal: number | null;
  memUsed: number | null;
  diskTotal: number | null;
  diskFree: number | null;
  /** Octets reçus et envoyés au total (appli de bureau seulement). */
  netRx: number | null;
  netTx: number | null;
  online: boolean;
  /** Type de connexion estimé par le navigateur (« 4g », « wifi »…), si connu. */
  link: string | null;
  /** Secondes depuis le démarrage (ordinateur, ou ouverture de la page). */
  uptime: number;
  battery: Battery | null;
  procs: Proc[];
}

interface Nav extends Navigator {
  getBattery?: () => Promise<{ level: number; charging: boolean }>;
  deviceMemory?: number;
  connection?: { effectiveType?: string; type?: string };
  userAgentData?: { platform?: string };
}

/** Nom lisible du système d'après le navigateur. */
export function osName(ua: string, platform = ''): string {
  const s = (platform + ' ' + ua).toLowerCase();
  if (/android/.test(s)) return 'Android';
  if (/iphone|ipad|ios/.test(s)) return 'iOS';
  if (/mac/.test(s)) return 'macOS';
  if (/win/.test(s)) return 'Windows';
  if (/cros/.test(s)) return 'ChromeOS';
  if (/linux/.test(s)) return 'Linux';
  return 'Inconnu';
}

/** Charge de l'onglet : part du temps passée en tâches longues (Chromium), mesurée en continu. */
let busy = 0, since = performance.now();
try {
  new PerformanceObserver(l => { for (const e of l.getEntries()) busy += e.duration; }).observe({ type: 'longtask', buffered: false });
} catch { /* non pris en charge : charge inconnue */ }
const longtasks = typeof PerformanceObserver !== 'undefined' && PerformanceObserver.supportedEntryTypes?.includes('longtask');
function tabLoad(): number | null {
  if (!longtasks) return null;
  const now = performance.now(), v = Math.min(100, busy / Math.max(1, now - since) * 100);
  busy = 0; since = now;
  return v;
}

async function browserInfo(): Promise<SysInfo> {
  const n = navigator as Nav;
  const [bat, est] = await Promise.all([
    n.getBattery ? n.getBattery().then(b => ({ level: Math.round(b.level * 100), charging: b.charging }), () => null) : null,
    navigator.storage?.estimate ? navigator.storage.estimate().catch(() => null) : null
  ]);
  const heap = (performance as Performance & { memory?: { usedJSHeapSize: number } }).memory;
  const quota = est?.quota ?? null;
  return {
    source: 'navigateur',
    os: osName(navigator.userAgent, n.userAgentData?.platform),
    host: location.hostname || 'local',
    cpuName: 'Processeur (masqué par le navigateur)',
    cores: navigator.hardwareConcurrency || 1,
    cpu: tabLoad(),
    memTotal: n.deviceMemory ? n.deviceMemory * 2 ** 30 : null,
    memUsed: heap ? heap.usedJSHeapSize : null,
    diskTotal: quota,
    diskFree: quota !== null ? quota - (est?.usage ?? 0) : null,
    netRx: null,
    netTx: null,
    online: navigator.onLine,
    link: n.connection?.type && n.connection.type !== 'unknown' ? n.connection.type : n.connection?.effectiveType ?? null,
    uptime: Math.round(performance.now() / 1000),
    battery: bat,
    procs: []
  };
}

async function tauriInfo(): Promise<SysInfo> {
  const { invoke } = await import('@tauri-apps/api/core');
  const r = await invoke<Omit<SysInfo, 'source' | 'online' | 'link'>>('system_info');
  return { ...r, battery: r.battery && { level: Math.round(r.battery.level), charging: r.battery.charging }, source: 'système', online: navigator.onLine, link: null };
}

export const readInfo = (): Promise<SysInfo> => (inTauri() ? tauriInfo() : browserInfo());

/** Taille lisible : « 3,2 Go ». */
export function bytes(n: number | null): string {
  if (n === null || !isFinite(n)) return '—';
  const u = ['o', 'Ko', 'Mo', 'Go', 'To'];
  let i = 0;
  while (n >= 1024 && i < u.length - 1) { n /= 1024; i++; }
  return (i ? n.toLocaleString('fr-FR', { maximumFractionDigits: n < 10 ? 1 : 0 }) : String(Math.round(n))) + ' ' + u[i];
}

/** Durée lisible : « 2 j 3 h », « 5 h 12 min », « 42 s ». */
export function duration(s: number): string {
  const d = Math.floor(s / 86400), h = Math.floor(s % 86400 / 3600), m = Math.floor(s % 3600 / 60);
  if (d) return `${d} j ${h} h`;
  if (h) return `${h} h ${m} min`;
  if (m) return `${m} min`;
  return `${Math.round(s)} s`;
}
