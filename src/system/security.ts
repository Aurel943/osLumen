/**
 * Sécurité : antivirus (moteur ClamAV, commandes av_*) et état des protections de l'ordinateur.
 * Seulement dans la session Lumen OS ; sur le site, une démo sans aucune analyse.
 */
import { emit } from '../core/bus';
import { inTauri } from '../core/env';
import { store } from '../core/store';
import { S, saveS } from '../settings/state';
import { toast, urgent } from '../shell/toast';
import { openApp } from '../wm/wm';
import { adminDo, type AdminAction } from './admin';
import { errText, isLive } from './controls';
import { lastInfo } from './live';
import { backupDue } from './regles';
import { demoSecurity } from './securityDemo';

export interface Signatures { version: number; count: number; date: number }
export interface Item { id: string; name: string; path: string; threat: string; date: number; size: number }
export interface Found { path: string; label: string; threat: string; state: 'trouve' | 'quarantaine' | 'erreur' }
export type ScanKind = 'rapide' | 'complete' | 'choix' | 'cle';
export interface Scan { running: boolean; kind: ScanKind | ''; total: number; done: number; current: string; found: Found[]; skipped: number; errors: number; cancelled: boolean; error: string | null; ended: number }
export interface AvStatus { installed: boolean; signatures: Signatures | null; updating: boolean; watching: boolean; quarantine: Item[]; scan: Scan }
export interface Protections { firewall: boolean | null; autoUpdates: boolean | null; apparmor: boolean; isolation: boolean; secureBoot: boolean | null; encrypted: boolean | null; /** Sites dangereux connus du Navigateur ; null : protection coupée. */ sites: number | null }
export interface LastScan { t: number; files: number; found: number }

/** État partagé entre l'appli Sécurité, les notifications et Fichiers. */
export const SEC: { av: AvStatus | null; prot: Protections | null; live: boolean; ready: boolean } = { av: null, prot: null, live: false, ready: false };
export const lastScan = (): LastScan | null => store.get<LastScan | null>('analyse', null);

async function call<T>(cmd: string, args?: Record<string, unknown>): Promise<T> {
  const { invoke } = await import('@tauri-apps/api/core');
  return invoke<T>(cmd, args);
}

export async function refreshSecurity(): Promise<void> {
  if (inTauri()) [SEC.av, SEC.prot, SEC.live] = await Promise.all([call<AvStatus | null>('av_status').catch(() => null), call<Protections | null>('protections').catch(() => null), isLive()]);
  else Object.assign(SEC, demoSecurity.state());
  SEC.ready = true; emit('security');
}

/** L'antivirus peut analyser maintenant : installé, avec ses signatures. */
export const avReady = (): boolean => !!SEC.av?.installed && !!SEC.av.signatures;
/** Proposer l'analyse dans Fichiers : seulement là où elle est réelle. */
export const canScan = (): boolean => inTauri() && avReady();

export async function startScan(kind: ScanKind, path?: string): Promise<void> {
  try {
    if (inTauri()) await call('av_scan', { kind, path: path ?? null });
    else demoSecurity.scan(kind as 'rapide' | 'complete', onScan);
  } catch (e) { toast('Analyse impossible', errText(e), 'error'); }
}
export const cancelScan = (): void => { if (inTauri()) void call('av_cancel'); else demoSecurity.cancel(onScan); };
/** Met en quarantaine toutes les menaces de la dernière analyse. */
export async function isolateFound(): Promise<void> {
  if (inTauri()) await call('av_isolate').finally(refreshSecurity); else { demoSecurity.isolate(); await refreshSecurity(); }
}
export async function restoreItem(id: string): Promise<string> {
  const p = inTauri() ? await call<string>('av_restore', { id }) : demoSecurity.take([id]);
  emit('fs:changed'); await refreshSecurity(); return p;
}
export async function purgeItems(ids: string[]): Promise<void> {
  if (inTauri()) await call('av_purge', { ids }); else demoSecurity.take(ids);
  await refreshSecurity();
}
export function setWatch(on: boolean): Promise<void> { return inTauri() ? call('av_watch', { on }) : Promise.resolve(); }

let before = '';
/** Avancement d'une analyse ; à la fin, une notification si l'appli Sécurité n'a rien demandé ou si une menace est trouvée. */
function onScan(s: Scan): void {
  if (!SEC.av) return;
  SEC.av.scan = s;
  const id = `${s.kind}${s.ended}`;
  if (!s.running && s.ended && before !== id) {
    before = id;
    const open = () => openApp('security');
    if (s.error) { if (s.kind !== 'cle') toast('Analyse interrompue', s.error, 'error', open); }
    else if (!s.cancelled) {
      if (s.kind === 'rapide' || s.kind === 'complete') store.set('analyse', { t: s.ended, files: s.done, found: s.found.length } satisfies LastScan);
      const n = s.found.filter(f => f.state === 'trouve').length;
      if (n) urgent(n > 1 ? `${n} menaces trouvées` : 'Menace trouvée', `${s.found[0].label.split('/').at(-1)}. Cliquez pour ${n > 1 ? 'les' : 'le'} mettre en quarantaine.`, 'notif', open);
      else if (s.kind !== 'cle') toast('Analyse terminée', `${s.done.toLocaleString('fr-FR')} fichiers analysés, aucune menace trouvée.`, 'notif', open);
    }
  }
  emit('security');
}

/** Clé USB branchée : ses programmes et documents sont analysés en arrière-plan (jusqu'à la fin d'une analyse en cours). */
export async function scanDrive(seg: string): Promise<void> {
  if (S.avWatch && canScan() && !SEC.av?.scan.running) await call('av_scan', { kind: 'cle', path: seg }).catch(() => { /* une analyse a commencé entre-temps */ });
}

export interface Check { id: string; label: string; text: string; /** null : information, sans effet sur l'état général. */ ok: boolean | null; action?: string }
/** Protections à montrer, et ce qu'on peut y faire. */
export function checks(av: AvStatus | null, p: Protections | null, now = Date.now(), lockOk = true, live = false): Check[] {
  const l: Check[] = [];
  const add = (id: string, label: string, ok: boolean | null, text: string, action?: string) => l.push({ id, label, ok, text, ...(action && ok !== true ? { action } : {}) });
  if (av) {
    const age = av.signatures ? Math.floor((now - av.signatures.date) / 86_400_000) : 0;
    if (!av.installed) add('av', 'Antivirus', false, 'Il n’est pas installé.', 'Installer');
    else if (!av.signatures && live) add('av', 'Antivirus', null, 'Il fonctionne une fois Lumen OS installé.');
    else if (!av.signatures) add('av', 'Antivirus', false, 'Ses signatures se téléchargent : il est prêt quelques minutes après la première connexion à Internet.', 'Télécharger');
    else if (age > 7) add('av', 'Antivirus', false, `Ses signatures ont ${age} jours : les menaces récentes lui échappent.`, 'Mettre à jour');
    else add('av', 'Antivirus', true, `${av.signatures.count.toLocaleString('fr-FR')} menaces connues, signatures ${age < 1 ? 'du jour' : age === 1 ? 'd’hier' : `d’il y a ${age} jours`}`);
    if (av.installed && av.signatures) add('watch', 'Surveillance des fichiers qui arrivent', av.watching, av.watching ? 'Téléchargements, Bureau, clés USB et programmes .exe avant leur lancement' : 'Les téléchargements ne sont pas analysés.', 'Activer');
  }
  if (p) {
    add('fw', 'Pare-feu', p.firewall === true, p.firewall === null ? 'Il n’est pas installé.' : p.firewall ? 'Les connexions venues du réseau sont refusées' : 'L’ordinateur est joignable depuis le réseau.', p.firewall === null ? undefined : 'Activer');
    add('auto', 'Correctifs de sécurité automatiques', p.autoUpdates === true, p.autoUpdates ? 'Les failles du système sont corrigées chaque jour, sans rien demander' : 'Les failles connues restent ouvertes jusqu’à votre prochaine mise à jour.', 'Activer');
    add('lock', 'Verrouillage de l’écran', lockOk, lockOk ? 'Un mot de passe protège la session' : 'Sans mot de passe, n’importe qui ouvre votre session.');
    add('sites', 'Sites dangereux', p.sites === null ? false : p.sites ? true : null, p.sites === null ? 'Le Navigateur ne les bloque plus : bouton bouclier, à côté de l’adresse.'
      : p.sites ? `${p.sites.toLocaleString('fr-FR')} sites d’hameçonnage ou piégés bloqués par le Navigateur` : 'La liste se télécharge à la première connexion à Internet.');
    add('iso', 'Pages web isolées', p.isolation, p.isolation ? 'Une page piégée n’atteint ni vos fichiers ni vos programmes' : 'Le bac à sable ne fonctionne pas sur cet ordinateur.');
    add('aa', 'Programmes confinés (AppArmor)', p.apparmor, p.apparmor ? 'Le noyau limite ce que les programmes sensibles peuvent faire' : 'Le noyau ne confine pas les programmes.');
    if (p.secureBoot !== null) add('sb', 'Démarrage sécurisé', p.secureBoot ? true : null, p.secureBoot ? 'Seul un système signé peut démarrer' : 'Il s’active dans le BIOS de l’ordinateur.');
    if (p.encrypted !== null) add('enc', 'Disque chiffré', p.encrypted ? true : null, p.encrypted ? 'Vos fichiers sont illisibles si l’ordinateur est volé' : 'Il se choisit à l’installation de Lumen OS (case « Chiffrer le système »).');
  }
  return l;
}

/** Au démarrage : surveillance, menaces bloquées, et analyse rapide régulière. */
export async function initSecurityWatch(): Promise<void> {
  await refreshSecurity();
  if (!inTauri() || !SEC.av) return;
  const { listen } = await import('@tauri-apps/api/event');
  await listen<Scan>('av:scan', e => onScan(e.payload));
  await listen<{ name: string; threat: string; label: string; isolated: boolean }[]>('av:menace', e => {
    const [b] = e.payload, n = e.payload.length;
    urgent(n > 1 ? `${n} menaces bloquées` : `Menace bloquée : « ${b.name} »`, `${b.threat}. ${b.isolated ? 'Le fichier est en quarantaine.' : 'Le fichier n’a pas pu être déplacé : ne l’ouvrez pas.'}`, 'notif', () => openApp('security'));
    emit('fs:changed'); void refreshSecurity();
  });
  await listen<string>('av:echec', e => toast('Programme non vérifié', `L’antivirus n’a pas pu l’examiner : ${e.payload}.`, 'error', () => openApp('security')));
  if (S.avWatch) await setWatch(true).catch(() => { /* surveillance impossible : l'appli Sécurité le montre */ });
  setTimeout(refreshSecurity, 1500);
  setInterval(async () => {
    await refreshSecurity();
    const b = lastInfo()?.battery;
    // Ni sur batterie, ni en mode essai.
    if (avReady() && !SEC.live && !SEC.av?.scan.running && !(b && !b.charging) && backupDue(lastScan()?.t ?? 0, S.avEvery, Date.now())) void startScan('rapide');
  }, 15 * 60_000);
}

const FIX: Record<string, [AdminAction, string[], string, string?]> = {
  fw: ['pare-feu', ['activer'], 'Pare-feu activé'], auto: ['maj-auto', ['oui'], 'Correctifs automatiques activés'], av: ['antivirus', ['maj'], 'Mise à jour demandée', 'Les signatures arrivent dans quelques minutes.']
};
/** Active une protection de la liste `checks` ; renvoie le message à montrer. Le système demande lui-même le mot de passe. */
export async function fixProtection(id: string): Promise<[string, string?] | null> {
  if (id === 'watch') { S.avWatch = true; saveS(); if (!inTauri()) demoSecurity.watch(true); await setWatch(true); await new Promise(f => setTimeout(f, 300)); return null; }
  const [action, args, done, more] = FIX[id];
  await adminDo(action, id === 'av' && !SEC.av?.installed ? ['installer'] : args);
  if (!inTauri()) demoSecurity.protect(id === 'fw' ? 'firewall' : 'autoUpdates');
  return more ? [done, more] : [done];
}
