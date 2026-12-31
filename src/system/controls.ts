/**
 * Pilotage du vrai système (appli de bureau) : volume, Wi-Fi, Bluetooth, alimentation, ouverture de fichiers.
 * Dans un navigateur, chaque fonction renvoie null ou rejette : le navigateur n'a pas accès à ces réglages.
 */
import { inTauri } from '../core/env';

export interface Volume { level: number; muted: boolean; backend: string }
export interface Radios { wifi: boolean | null; ssid: string | null; bluetooth: boolean | null; canToggleWifi: boolean; canScan: boolean; backend: string }
export interface Network { ssid: string; signal: number; secure: boolean; active: boolean; /** Déjà enregistré. */ known: boolean }
/** Connexion en cours et ses adresses. */
export interface Lien { genre: 'wifi' | 'ethernet'; nom: string; ip: string; ip6: string; passerelle: string; dns: string[]; mac: string }
/** Programmes .exe / .msi : natifs (Windows) ou via la couche de compatibilité (Linux). */
export interface ExeSupport { available: boolean; native: boolean; firstRun: boolean; /** Code Intel traduit pour un processeur ARM : plus lent. */ translated: boolean; /** Peut être ajoutée ici, à la demande. */ installable: boolean; reason: string | null }
export type PowerAction = 'shutdown' | 'reboot' | 'suspend' | 'logout';

async function call<T>(cmd: string, args?: Record<string, unknown>): Promise<T> {
  if (!inTauri()) throw new Error('Disponible seulement dans Lumen OS installé');
  const { invoke } = await import('@tauri-apps/api/core');
  return invoke<T>(cmd, args);
}
const orNull = <T>(p: Promise<T>): Promise<T | null> => p.catch(() => null);

export const getVolume = (): Promise<Volume | null> => (inTauri() ? orNull(call<Volume>('volume_get')) : Promise.resolve(null));
export const setVolume = (level?: number, muted?: boolean): Promise<Volume> => call('volume_set', { level: level === undefined ? null : Math.round(level), muted: muted ?? null });

export const getRadios = (): Promise<Radios | null> => (inTauri() ? orNull(call<Radios>('radios')) : Promise.resolve(null));
export const setWifi = (on: boolean): Promise<Radios> => call('wifi_set', { on });
export const scanWifi = (): Promise<Network[]> => call('wifi_scan');
export const connectWifi = (ssid: string, password?: string, hidden = false): Promise<Radios> => call('wifi_connect', { ssid, password: password || null, hidden });
/** Réseaux Wi-Fi enregistrés, à portée ou non. */
export const wifiConnus = (): Promise<string[]> => (inTauri() ? call<string[]>('wifi_connus').catch(() => []) : Promise.resolve([]));
export const wifiOublier = (ssid: string): Promise<Radios> => call('wifi_oublier', { ssid });
export const getLiens = (): Promise<Lien[]> => (inTauri() ? call<Lien[]>('liens').catch(() => []) : Promise.resolve([]));
export const disconnectWifi = (): Promise<Radios> => call('wifi_disconnect');
export const setBluetooth = (on: boolean): Promise<Radios> => call('bluetooth_set', { on });

export const power = (action: PowerAction): Promise<void> => call('power', { action });
interface SessionInfo { isSession: boolean; live: boolean; softRender?: boolean; changer?: boolean; virtuel?: boolean }
const info = (): Promise<SessionInfo | null> => (inTauri() ? orNull(call<SessionInfo>('session_info')) : Promise.resolve(null));
export const isSession = async (): Promise<boolean> => (await info())?.isSession ?? false;
/** Mode essai : Lumen OS démarré depuis l'image ISO, installateur disponible. */
export const isLive = async (): Promise<boolean> => (await info())?.live ?? false;
/** Un autre compte peut ouvrir sa session sans fermer celle-ci. */
export const peutChanger = async (): Promise<boolean> => (await info())?.changer ?? false;
export const changerCompte = (): Promise<void> => call('changer_compte');
/** Machine virtuelle : « Mettre en veille » y verrouille et éteint l'écran, car elle ne se réveillerait pas. */
export const isVirtuel = async (): Promise<boolean> => (await info())?.virtuel ?? false;
/** Affichage sans accélération graphique (machine virtuelle…) : effets allégés par défaut. */
export const isSoftRender = async (): Promise<boolean> => (await info())?.softRender ?? false;
/** Inactivité au clavier et à la souris dans toute la session (ms) ; null hors de la session Lumen OS. */
export const idleMs = (): Promise<number | null> => (inTauri() ? call<number | null>('idle_ms').catch(() => null) : Promise.resolve(null));
/** Verrouillage de l'écran : mot de passe du compte exigé (session Lumen OS installée) et identifiant du compte. */
export interface LockInfo { account: boolean; login: string; /** Nom choisi à la création du compte. */ name: string }
export const lockInfo = (): Promise<LockInfo | null> => (inTauri() ? orNull(call<LockInfo>('lock_info')) : Promise.resolve(null));
/** Session Lumen OS : réduit les autres fenêtres et capture clavier et souris jusqu'au déverrouillage. */
export const lockEngage = (): Promise<void> => (inTauri() ? call<void>('lock_engage').catch(() => undefined) : Promise.resolve());
/** Lève le verrouillage ; avec le mot de passe du compte, rejette (message lisible) s'il est faux. */
export const lockUnlock = (password?: string): Promise<void> => (inTauri() ? call<void>('lock_unlock', { password: password ?? null }) : Promise.resolve());
/** Lecteur d'écran Orca (session Lumen OS) : null s'il n'est pas disponible, sinon son état après la demande. */
export const screenReader = (on?: boolean): Promise<boolean | null> => (inTauri() ? call<boolean | null>('screen_reader', { on: on ?? null }).catch(() => null) : Promise.resolve(null));
/** Taille de l'affichage de l'appli de bureau (1 = 100 %). */
export async function setZoom(f: number): Promise<void> {
  if (!inTauri()) return;
  const { getCurrentWebview } = await import('@tauri-apps/api/webview');
  await getCurrentWebview().setZoom(f);
  // WebKitGTK agrandit deux fois les traits écrits en CSS : ils sont divisés par --z.
  document.documentElement.style.setProperty('--z', String(f));
}
/** Taille de l'affichage conseillée pour l'écran principal (session Lumen OS) ; null ailleurs. */
export const zoomConseille = (): Promise<number | null> => (inTauri() ? orNull(call<number | null>('zoom_conseille')) : Promise.resolve(null));
/** Sorties audio et micros (Linux) ; null ailleurs. */
export interface AudioDev { id: string; name: string; current: boolean }
export interface Audio { outputs: AudioDev[]; inputs: AudioDev[]; mic: [number, boolean] | null }
export const audioDevices = (): Promise<Audio | null> => (inTauri() ? orNull(call<Audio | null>('audio_devices')) : Promise.resolve(null));
export const audioSelect = (id: string): Promise<Audio | null> => call('audio_select', { id });
export const micSet = (level?: number, muted?: boolean): Promise<void> => call('mic_set', { level: level ?? null, muted: muted ?? null });
/** Son de chaque appli qui en joue (session Linux). */
export interface SonAppli { nom: string; ids: number[]; niveau: number; muet: boolean }
export const sonsApplis = (): Promise<SonAppli[]> => (inTauri() ? call<SonAppli[]>('sons_applis').catch(() => []) : Promise.resolve([]));
export const sonAppli = (nom: string, niveau?: number, muet?: boolean): Promise<SonAppli[]> => call('son_appli', { nom, niveau: niveau ?? null, muet: muet ?? null });
/** D'où vient une appli de l'ordinateur, et ce qui partirait avec elle. */
export interface Origine { genre: 'boutique' | 'paquet' | 'appimage' | 'exe' | 'vital' | 'inconnue'; id: string; avec: string[] }
export const appliOrigine = (cle: string): Promise<Origine> => call('appli_origine', { cle });
export const appliRetirer = (cle: string): Promise<void> => call('appli_retirer', { cle });
/** Applis de l'ordinateur qui ont demandé à s'ouvrir avec la session. */
export interface Auto { cle: string; name: string }
export const autostartListe = (): Promise<Auto[]> => (inTauri() ? call<Auto[]>('autostart_liste').catch(() => []) : Promise.resolve([]));
/** Faux si la session avait déjà commencé : rien ne doit s'ouvrir deux fois. */
export const autostartLancer = (sauf: string[]): Promise<boolean> => (inTauri() ? call<boolean>('autostart_lancer', { sauf }).catch(() => false) : Promise.resolve(true));
export const installSystem = (): Promise<void> => call('install_system');
/** Ouvre un fichier (chemin relatif au dossier personnel) avec l'appli par défaut de l'ordinateur. */
export const exeSupport = (): Promise<ExeSupport | null> => (inTauri() ? orNull(call<ExeSupport>('exe_support')) : Promise.resolve(null));
export const runExe = (path: string): Promise<void> => call('exe_run', { path });
export const exeSupportSet = (on: boolean): Promise<void> => call('exe_support_set', { on });
/** Appli Linux venue d'un fichier .deb ou .AppImage (installer.rs). */
export interface Paquet { genre: 'deb' | 'appimage'; nom: string; version: string; installee: string | null; /** Version du fichier comparée à celle déjà installée. */ ordre: '' | 'plus' | 'moins' | 'meme'; /** Ce même .AppImage est déjà installé. */ cle: string | null; refus: string | null }
export const paquetLire = (path: string): Promise<Paquet> => call('paquet_lire', { path });
export const paquetInstaller = (path: string): Promise<{ cle: string | null; nom: string; maj: boolean }> => call('paquet_installer', { path });
export const exeTool = (tool: 'uninstaller' | 'winecfg'): Promise<void> => call('exe_tool', { tool });
export const openExternal = (path: string): Promise<void> => call('open_path', { path });

/** Message d'erreur lisible, venu de Rust (texte) ou du navigateur (Error). */
export const errText = (e: unknown): string => (e instanceof Error ? e.message : String(e));

/** Mises à jour : version installée et publiée, paquets du système à mettre à jour (Linux). */
export interface Updates { build: number | null; latest: number | null; page: string; selfUpdate: boolean; /** Mise à jour par remplacement de l'appli (Windows, macOS, AppImage). */ appUpdate?: boolean; system: string[] | null; error: string | null }
export const checkUpdates = (): Promise<Updates | null> => (inTauri() ? orNull(call<Updates>('updates_check')) : Promise.resolve(null));
export const installUpdates = (lumen: boolean): Promise<void> => call('updates_install', { lumen });
/** Nouvelle version de Lumen OS publiée (pas pour une version de développement, sans numéro). */
export const lumenOutdated = (u: Updates): boolean => u.build !== null && u.latest !== null && u.latest > u.build;

/** Boutique : applis Linux de Flathub, installées pour l'utilisateur avec Flatpak. */
export interface StoreApp { id: string; name: string; summary: string; icon: string | null; /** Faux : n'existe pas pour ce processeur. */ ici?: boolean }
export interface StoreStatus { available: boolean; reason: string | null; /** « x86_64 », « aarch64 »… */ arch?: string }
export const storeStatus = (): Promise<StoreStatus | null> => (inTauri() ? orNull(call<StoreStatus>('store_status')) : Promise.resolve(null));
export const storeSearch = (query: string): Promise<StoreApp[]> => call('store_search', { query });
export const storeInstalled = (): Promise<StoreApp[]> => call('store_installed');
/** Renvoie l'identifiant sous lequel l'appli est installée : Flathub en renomme parfois. */
export const storeInstall = (id: string): Promise<string> => call('store_install', { id });
export const storeRemove = (id: string): Promise<void> => call('store_remove', { id });
/** Site d'une appli dans sa propre fenêtre de Chrome ; faux si Chrome n'est pas installé. */
export const storeSite = (id: string): Promise<boolean> => call('store_site', { id });
export const storeLaunch = (id: string): Promise<void> => call('store_launch', { id });
