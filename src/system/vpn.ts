/** VPN de l'ordinateur (session Linux, src-tauri/src/vpn_cmd.rs) : liste, connexion, et celui de l'espace affiché. */
import { inTauri } from '../core/env';
import { courant, espaces } from '../settings/espaces';
import { errText } from './controls';
import { toast, urgent } from '../shell/toast';
import { openApp } from '../wm/wm';

export interface Vpn { id: string; name: string; kind: string; active: boolean }
export async function vpnCall(cmd: string, args?: Record<string, unknown>): Promise<Vpn[]> {
  const { invoke } = await import('@tauri-apps/api/core');
  return invoke<Vpn[]>(cmd, args);
}
export const vpnListe = (): Promise<Vpn[]> => (inTauri() ? vpnCall('vpn_list').catch(() => []) : Promise.resolve([]));
export const vpnBasculer = (id: string, on: boolean): Promise<Vpn[]> => vpnCall('vpn_set', { id, on, user: null, password: null, keep: false });

/** Ce qu'il faut couper puis connecter : seuls les VPN confiés à un espace sont touchés. */
export function aChanger(l: Vpn[], voulu: string, geres: string[]): { couper: string[]; mettre: string } {
  return { couper: l.filter(v => v.active && v.id !== voulu && geres.includes(v.id)).map(v => v.id), mettre: voulu && l.some(v => v.id === voulu && !v.active) ? voulu : '' };
}

let enCours = false, encore = false, t = 0;
async function suivre(): Promise<void> {
  if (enCours) { encore = true; return; }
  enCours = true;
  try {
    do {
      encore = false;
      const e = courant(), geres = espaces().map(x => x?.vpn ?? '').filter(Boolean);
      if (!geres.length) break;
      const l = await vpnListe(), { couper, mettre } = aChanger(l, e?.vpn ?? '', geres), nom = (id: string) => l.find(v => v.id === id)?.name ?? 'VPN';
      for (const id of couper) await vpnBasculer(id, false).then(() => toast(`VPN « ${nom(id)} » déconnecté`, undefined, null), x => urgent('VPN toujours connecté', errText(x)));
      if (e?.vpn && !l.some(v => v.id === e.vpn)) urgent('VPN introuvable', `Celui de l’espace ${e.nom} n’existe plus : la connexion est directe.`, 'error', () => openApp('settings', 'reseau'));
      if (mettre) await vpnBasculer(mettre, true).then(() => toast(`VPN « ${nom(mettre)} » connecté`, `Pour l’espace ${e!.nom}`, null), x => urgent('VPN non connecté', /^(besoin|refus)$/.test(errText(x)) ? `L’espace ${e!.nom} passe par une connexion directe : le VPN demande un mot de passe. Cliquez pour le donner.` : `L’espace ${e!.nom} passe par une connexion directe : ${errText(x)}.`, 'error', () => openApp('settings', 'reseau')));
    } while (encore);
  } finally { enCours = false; }
}
/** Un moment après le changement d'espace : traverser plusieurs espaces ne connecte pas chaque VPN au passage. */
export function suivreVpn(): void { if (!inTauri()) return; clearTimeout(t); t = window.setTimeout(() => void suivre(), 1200); }
