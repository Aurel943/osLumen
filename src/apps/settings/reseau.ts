/** Paramètres › Réseau : Internet, partages, VPN (session Linux, voir src-tauri/src/vpn_cmd.rs). */
import { esc } from '../../core/dom';
import { inTauri } from '../../core/env';
import { errText, getLiens, wifiConnus, wifiOublier, type Lien } from '../../system/controls';
import { lastInfo } from '../../system/live';
import { toast } from '../../shell/toast';
import { openApp, type Win } from '../../wm/wm';
import { ask } from '../../wm/dialog';
import { card, group } from './cartes';

interface Vpn { id: string; name: string; kind: string; active: boolean }
const V: { list: Vpn[] | null; error: string; busy: string; asking: string; wrong: boolean } = { list: null, error: '', busy: '', asking: '', wrong: false };
let liens: Lien[] = [], connus: string[] = [];

async function call(cmd: string, args?: Record<string, unknown>): Promise<Vpn[]> {
  const { invoke } = await import('@tauri-apps/api/core');
  return invoke<Vpn[]>(cmd, args);
}
export async function netLoad(w: Win): Promise<void> {
  if (!inTauri()) return;
  void Promise.all([getLiens(), wifiConnus()]).then(r => { [liens, connus] = r; if (w.el.isConnected) w.refresh!(); });
  try { V.list = await call('vpn_list'); V.error = ''; } catch (e) { V.list = null; V.error = errText(e); }
  if (w.el.isConnected) w.refresh!();
}

export function netSection(): string {
  const on = lastInfo()?.online ?? navigator.onLine, app = inTauri(), dis = V.busy ? 'disabled' : '';
  const row = (v: Vpn) => card(esc(v.name), `${v.kind} · ${V.busy === v.id ? 'Patientez…' : v.active ? 'Connecté : tout passe par ce VPN' : 'Déconnecté'}`, V.asking === v.id
    ? `<form class="pinf" data-vpnf="${esc(v.id)}"><input name="vu" placeholder="Nom d’utilisateur" aria-label="Nom d’utilisateur du VPN" autocomplete="off" spellcheck="false"><input type="password" name="vp" placeholder="Mot de passe" aria-label="Mot de passe du VPN" autocomplete="off" required><button type="button" data-vpn="cancel">Annuler</button><button class="pri">Se connecter</button></form>`
    : `<span class="btns"><button data-vpn="remove" data-id="${esc(v.id)}" ${dis} aria-label="Supprimer le VPN ${esc(v.name)}">Supprimer</button><button class="${v.active ? '' : 'pri'}" data-vpn="${v.active ? 'off' : 'on'}" data-id="${esc(v.id)}" ${dis}>${v.active ? 'Se déconnecter' : 'Se connecter'}</button></span>`, 'vpn wireguard openvpn');
  return group('Internet', card(on ? 'Connecté' : 'Hors ligne', 'Réseaux Wi-Fi : icône à droite de la barre des tâches, puis la flèche de la tuile Wi-Fi', '', 'wifi réseau internet connexion'),
    ...liens.map(l => card(l.genre === 'wifi' ? `Wi-Fi : ${esc(l.nom)}` : `Câble : ${esc(l.nom)}`, [['Adresse IP', l.ip], ['IPv6', l.ip6], ['Passerelle', l.passerelle], ['DNS', l.dns.join(', ')], ['Adresse de la carte', l.mac]].filter(x => x[1]).map(([k, v]) => `${k} : <span class="sel">${esc(v)}</span>`).join('<br>'), '', 'adresse ip mac dns passerelle')),
    )
    + group('Réseaux Wi-Fi enregistrés', ...connus.map(s => card(esc(s), '', `<span class="btns"><button data-wifix="${esc(s)}">Oublier</button></span>`, 'wifi oublier mot de passe')))
    + group('Partages réseau', card('NAS et autres ordinateurs', 'Leurs dossiers partagés s’ouvrent dans Fichiers', '<span class="btns"><button data-vpn="shares">Ouvrir</button></span>', 'smb samba serveur dossier partagé'))
    + group('VPN', ...(V.list ?? []).map(row), card('Ajouter un VPN', !app ? 'Dans Lumen OS installé : avec le fichier WireGuard (.conf) ou OpenVPN (.ovpn) de votre fournisseur ou de votre travail' : V.error ? esc(V.error) : 'Avec le fichier WireGuard (.conf) ou OpenVPN (.ovpn) donné par votre fournisseur ou votre travail',
      app && !V.error ? `<span class="btns"><button data-vpn="add" ${dis}>Choisir un fichier…</button></span>` : '', 'vpn wireguard openvpn réseau privé'));
}

const run = async (w: Win, id: string, f: () => Promise<Vpn[]>, done?: string) => {
  V.busy = id; w.refresh!();
  try { V.list = await f(); V.asking = ''; if (done) toast(done); }
  catch (e) {
    const m = errText(e);
    if (/^(besoin|refus)$/.test(m)) { V.asking = id; if (m === 'refus' || V.wrong) toast('Connexion refusée', 'Nom d’utilisateur ou mot de passe incorrect.', 'error'); V.wrong = true; }
    else toast('VPN', m[0].toUpperCase() + m.slice(1), 'error');
  }
  V.busy = ''; if (w.el.isConnected) w.refresh!();
};

export function netClick(w: Win, t: HTMLElement): boolean {
  const s = t.dataset.wifix;
  if (s) {
    ask(w.el, `Oublier le réseau « ${s} » ? Son mot de passe sera redemandé pour s’y reconnecter.`, null, () => void wifiOublier(s).then(async () => { [liens, connus] = await Promise.all([getLiens(), wifiConnus()]); w.refresh!(); }, e => toast('Impossible d’oublier ce réseau', errText(e), 'error')));
    return true;
  }
  const a = t.dataset.vpn, id = t.dataset.id ?? '', v = V.list?.find(x => x.id === id);
  if (!a) return false;
  if (a === 'shares') openApp('network');
  else if (a === 'cancel') { V.asking = ''; w.refresh!(); }
  else if (a === 'on') { V.wrong = false; void run(w, id, () => call('vpn_set', { id, on: true, user: null, password: null, keep: false }), 'VPN connecté'); }
  else if (a === 'off') void run(w, id, () => call('vpn_set', { id, on: false, user: null, password: null, keep: false }), 'VPN déconnecté');
  else if (a === 'remove') ask(w.el, `Supprimer le VPN « ${v?.name} » ? Il faudra son fichier de configuration pour le remettre.`, null, () => void run(w, id, () => call('vpn_remove', { id }), 'VPN supprimé'));
  else if (a === 'add') {
    const f = document.createElement('input'); f.type = 'file'; f.accept = '.conf,.ovpn';
    f.onchange = async () => { const x = f.files?.[0]; if (x) void run(w, 'add', async () => call('vpn_import', { name: x.name, text: x.size > 1_000_000 ? '' : await x.text() }), 'VPN ajouté'); };
    f.click();
  }
  return true;
}
export function netSubmit(w: Win, f: HTMLFormElement): boolean {
  const id = f.dataset.vpnf; if (!id) return false;
  const v = (n: string) => (f.elements.namedItem(n) as HTMLInputElement).value;
  void run(w, id, () => call('vpn_set', { id, on: true, user: v('vu') || null, password: v('vp'), keep: true }), 'VPN connecté');
  return true;
}
