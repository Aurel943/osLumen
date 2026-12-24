/**
 * Administration de l'ordinateur (session Lumen OS sur Linux) : comptes, ouverture de session, nom, pare-feu, services,
 * stockage et journal. Sur le site, une démo garde tout en mémoire et ne change rien.
 */
import { inTauri } from '../core/env';
import { plier } from '../fs/texte';
import { demoAdmin } from './adminDemo';

export interface Account { login: string; name: string; admin: boolean; me: boolean; online: boolean }
export interface AdminInfo { accounts: Account[]; autologin: string | null; hostname: string; firewall: boolean | null }
export interface Service { unit: string; description: string; failed: boolean }
export interface Storage { total: number; free: number; home: number | null; cache: number; logs: number; unused: string[] }
export interface LogEntry { time: number; source: string; text: string; count: number }
export type AdminAction = 'compte-ajouter' | 'mot-de-passe' | 'compte-admin' | 'compte-supprimer' | 'connexion-auto' | 'nom' | 'pare-feu' | 'service' | 'nettoyer' | 'maj-auto' | 'antivirus' | 'camera';

async function call<T>(cmd: string, args?: Record<string, unknown>): Promise<T> {
  const { invoke } = await import('@tauri-apps/api/core');
  return invoke<T>(cmd, args);
}
/** null : pas dans la session Lumen OS. */
export const adminInfo = (): Promise<AdminInfo | null> => (inTauri() ? call<AdminInfo | null>('admin_info').catch(() => null) : Promise.resolve(demoAdmin.info()));
/** Lance une action en administrateur ; `secret` : mot de passe du compte créé ou modifié. */
export const adminDo = (action: AdminAction, args: string[], secret?: string): Promise<string> =>
  (inTauri() ? call<string>('admin_do', { action, args, secret: secret ?? null }) : demoAdmin.act(action, args));
export const adminServices = (): Promise<Service[]> => (inTauri() ? call('admin_services') : Promise.resolve(demoAdmin.services()));
export const adminStorage = (): Promise<Storage> => (inTauri() ? call('admin_storage') : Promise.resolve(demoAdmin.storage()));
export const adminJournal = (): Promise<LogEntry[]> => (inTauri() ? call('admin_journal') : Promise.resolve(demoAdmin.journal()));
export const passwordChange = (old: string, next: string): Promise<void> => (inTauri() ? call('password_change', { old, new: next }) : Promise.resolve());

/** « Zoé Martin » → « zoe » ; un chiffre est ajouté si l'identifiant est pris. */
export function loginFrom(name: string, taken: string[] = []): string {
  const base = plier(name.trim().split(/\s+/)[0] ?? '').replace(/[^a-z0-9]/g, '').replace(/^\d+/, '').slice(0, 24);
  if (!base) return '';
  let l = base, i = 2;
  while (taken.includes(l)) l = `${base}${i++}`;
  return l;
}
export const validLogin = (l: string): boolean => /^[a-z][a-z0-9_-]{0,30}$/.test(l);
export const validHost = (n: string): boolean => /^[A-Za-z0-9]([A-Za-z0-9-]{0,61}[A-Za-z0-9])?$/.test(n);
/** Ce compte est le seul administrateur : ni ses droits ni lui ne peuvent partir. */
export const lastAdmin = (a: Account, all: Account[]): boolean => a.admin && all.filter(x => x.admin).length < 2;

export interface Rule { rule: string; label: string; /** « ufw allow X », que Lumen sait retirer. */ simple: boolean }
const PORTS: Record<string, string> = { '22/tcp': 'Connexion à distance (SSH)', '80/tcp': 'Site web (HTTP)', '443/tcp': 'Site web sécurisé (HTTPS)', '631/tcp': 'Partage d’imprimante', '445/tcp': 'Partage de fichiers (Samba)', '5900/tcp': 'Bureau à distance (VNC)', OpenSSH: 'Connexion à distance (SSH)' };
/** Règles posées par l'utilisateur, d'après « ufw show added ». */
export function parseRules(s: string): Rule[] {
  return s.split('\n').filter(l => l.startsWith('ufw ')).map(l => {
    const m = /^ufw allow (?:'([^']+)'|(\S+))$/.exec(l.trim()), rule = m ? m[1] ?? m[2] : l.trim().slice(4);
    return { rule, label: PORTS[rule] ?? '', simple: !!m };
  });
}
/** Port (« 8080 ») ou plage (« 6000-6010 ») et protocole → règle « 6000:6010/tcp » ; null si ce n'est pas un port. */
export function portRule(port: string, proto: string): string | null {
  const m = /^\s*(\d{1,5})\s*(?:[-:]\s*(\d{1,5}))?\s*$/.exec(port); if (!m) return null;
  const a = +m[1], b = m[2] ? +m[2] : a;
  return a < 1 || b > 65535 || b < a ? null : `${a === b ? a : `${a}:${b}`}/${proto === 'udp' ? 'udp' : 'tcp'}`;
}

const NAMES: [RegExp, string][] = [
  [/^NetworkManager\./, 'Réseau'], [/^wpa_supplicant/, 'Wi-Fi'], [/^bluetooth/, 'Bluetooth'], [/^cups(-browsed)?\./, 'Impression'], [/^ssh/, 'Connexion à distance (SSH)'],
  [/^lightdm/, 'Écran de connexion'], [/^dbus/, 'Messagerie entre programmes'], [/^polkit/, 'Demandes de mot de passe'], [/^udisks2/, 'Disques et clés USB'], [/^upower/, 'Batterie'],
  [/^cron\./, 'Tâches planifiées'], [/^systemd-journald/, 'Journal du système'], [/^systemd-logind/, 'Sessions'], [/^systemd-udevd/, 'Matériel'], [/^systemd-timesyncd|^chrony|^ntp/, 'Mise à l’heure'],
  [/^systemd-resolved/, 'Noms de sites (DNS)'], [/^ufw/, 'Pare-feu'], [/^unattended-upgrades/, 'Mises à jour de sécurité automatiques'], [/^clamav-freshclam/, 'Mise à jour de l’antivirus'], [/^clamav-daemon/, 'Antivirus'],
  [/^avahi/, 'Découverte du réseau local'], [/^ModemManager/, 'Modems et cartes SIM'], [/^accounts-daemon/, 'Comptes'], [/^rtkit/, 'Priorité du son'], [/^user@/, 'Session d’un utilisateur'], [/^getty@/, 'Console texte'],
  [/^(open-vm-tools|vmtoolsd)/, 'Outils VMware'], [/^spice-vdagent/, 'Outils de machine virtuelle'], [/^apparmor/, 'Confinement des programmes (AppArmor)']
];
export const serviceName = (s: Service): string => NAMES.find(([r]) => r.test(s.unit))?.[1] ?? (s.description || s.unit);
/** Services que lumen-admin refuse de redémarrer : la session se fermerait. */
export const vitalService = (u: string): boolean => /^(lightdm\.|gdm|sddm\.|display-manager\.|dbus|systemd-logind\.|user@|user-runtime-dir@|polkit\.)/.test(u);
