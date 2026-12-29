import { setBrightness } from '../system/brightness';
import { $, esc } from '../core/dom';
import { G } from '../core/glyphs';
import { inTauri } from '../core/env';
import { S, Q, saveS, type QuickKey } from '../settings/state';
import { apply } from '../settings/apply';
import { openApp, refreshApp } from '../wm/wm';
import { battText, renderTray } from './tray';
import { toast } from './toast';
import { play } from './sound';
import { lastInfo } from '../system/live';
import { DOWNLOAD_URL } from '../system/download';
import {
  connectWifi, disconnectWifi, errText, getLiens, getRadios, wifiOublier, getVolume, scanWifi, setBluetooth, setVolume, setWifi,
  type Lien, type Network, type Radios
} from '../system/controls';

type TileKey = Exclude<QuickKey, 'mute'> | 'night';
const TILES: [TileKey, string, string][] = [['wifi', 'Wi-Fi', G.wifi], ['bt', 'Bluetooth', G.bt], ['air', 'Mode avion', G.air], ['eco', 'Économiseur', G.eco], ['night', 'Mode nuit', G.moon], ['dnd', 'Ne pas déranger', G.dnd]];

/** État réel lu dans l'appli de bureau (null dans un navigateur ou si indisponible). */
let radios: Radios | null = null;
/** Dernier réglage du volume à la main. */
let volBouge = 0;
let netView = false, nets: Network[] | null = null, netErr = '', busy = '', openSsid = '', cache = false, lien: Lien | undefined;

const app = inTauri();
const online = () => lastInfo()?.online ?? navigator.onLine;

/** Reporte l'état réel du système dans les bascules Q. */
function sync(): void {
  if (!app) { Q.wifi = online(); return; }
  if (radios) {
    Q.wifi = !!radios.wifi;
    Q.bt = !!radios.bluetooth;
    if (Q.wifi || Q.bt) Q.air = false;
  }
}

/** Relit le volume et les radios du système, puis redessine. */
export async function refreshReal(): Promise<void> {
  if (!app) { sync(); renderQuick(); return; }
  const [r, v] = await Promise.all([getRadios(), getVolume()]);
  radios = r;
  // Curseur en mouvement : la mesure date d'avant, elle le ferait reculer.
  if (v && Date.now() - volBouge > 1500) { S.vol = v.level; Q.mute = v.muted; }
  sync(); apply(); renderQuick(); renderTray();
}

/** Pourquoi une tuile est grisée (texte de l'infobulle), ou '' si elle est utilisable. */
function disabled(k: TileKey): string {
  if (k === 'bt' || k === 'air') {
    if (!app) return 'Disponible dans Lumen OS installé';
    if (k === 'bt' && radios?.bluetooth == null) return 'Aucun Bluetooth pilotable sur cet ordinateur';
    if (k === 'air' && !radios?.canToggleWifi && radios?.bluetooth == null) return 'Non disponible sur cet ordinateur';
  }
  return '';
}

function tileLabel(k: TileKey, l: string): string {
  if (k !== 'wifi') return l;
  if (!app) return online() ? 'En ligne' : 'Hors ligne';
  if (radios?.wifi == null) return 'Pas de Wi-Fi';
  return radios.ssid && radios.wifi ? radios.ssid : l;
}

const bars = (sig: number) => {
  const n = sig >= 75 ? 3 : sig >= 50 ? 2 : sig >= 25 ? 1 : 0;
  const op = (i: number) => (i <= n ? '1' : '.25');
  return `<svg viewBox="0 0 24 24"><path d="M2.5 9a14 14 0 0 1 19 0" opacity="${op(3)}"/><path d="M5.5 12.5a9.5 9.5 0 0 1 13 0" opacity="${op(2)}"/><path d="M8.7 16a5 5 0 0 1 6.6 0" opacity="${op(1)}"/><circle cx="12" cy="19.3" r=".7"/></svg>`;
};

function renderNet(): void {
  const box = $('#qnet');
  const head = (toggle: string) => `<div class="qh"><button data-back aria-label="Retour">‹</button><b>Wi-Fi</b>${toggle}</div>`;
  if (!app) {
    const i = lastInfo();
    box.innerHTML = head('') + `<div class="nst"><b class="${online() ? 'ok' : 'ko'}">${online() ? 'Connecté à Internet' : 'Hors ligne'}</b><small>${i?.link ? 'Type de connexion : ' + esc(i.link) : 'Type de connexion non communiqué'}</small></div>
<p class="nmsg">Sur le site, le Wi-Fi est celui de votre appareil : un navigateur ne peut ni lister les réseaux ni les changer. Dans <a href="${DOWNLOAD_URL}" target="_blank" rel="noopener">Lumen OS installé</a>, cette liste montre les vrais réseaux et permet de s’y connecter.</p>`;
    return;
  }
  const on = !!radios?.wifi;
  const tg = radios?.canToggleWifi ? `<button class="tg ${on ? 'on' : ''}" data-wt aria-label="Wi-Fi" aria-pressed="${on}"></button>` : '';
  let body: string;
  if (radios?.wifi == null) body = '<p class="nmsg">Aucune carte Wi-Fi pilotable sur cet ordinateur (une machine virtuelle passe en général par un câble virtuel).</p>';
  else if (!on) body = '<p class="nmsg">Le Wi-Fi est désactivé.</p>';
  else if (!radios.canScan) body = `<div class="nst"><b>${radios.ssid ? esc(radios.ssid) : 'Non connecté'}</b><small>La liste des réseaux se trouve dans les réglages du système.</small></div>`;
  else if (netErr) body = `<p class="nmsg err">${esc(netErr)}</p>`;
  else if (!nets) body = '<p class="nmsg">Recherche des réseaux…</p>';
  else if (!nets.length) body = '<p class="nmsg">Aucun réseau trouvé.</p>';
  else body = `<div class="nl">${nets.map(n => {
    const open = openSsid === n.ssid, wait = busy === n.ssid;
    const state = n.active ? 'Connecté' + (n.secure ? ', sécurisé' : '') : (n.secure ? 'Sécurisé' : 'Ouvert') + (n.known ? ', enregistré' : '');
    const oubli = n.known ? `<button type="button" data-oubli="${esc(n.ssid)}" ${wait ? 'disabled' : ''}>Oublier</button>` : '';
    const act = !open ? '' : n.active
      ? `<div class="na">${lien?.ip ? `<small class="nip">Adresse IP : ${esc(lien.ip)}</small>` : ''}${oubli}<button data-disc ${wait ? 'disabled' : ''}>Se déconnecter</button></div>`
      : `<form class="na" data-ssid="${esc(n.ssid)}">${n.secure && !n.known ? '<input type="password" name="pw" placeholder="Mot de passe" aria-label="Mot de passe du réseau" autocomplete="off">' : ''}${oubli}<button class="pri" ${wait ? 'disabled' : ''}>${wait ? 'Connexion…' : 'Se connecter'}</button></form>`;
    return `<div class="net ${n.active ? 'act' : ''} ${open ? 'open' : ''}"><button class="nh" data-net="${esc(n.ssid)}">${bars(n.signal)}<span><b>${esc(n.ssid)}</b><small>${state}</small></span>${n.secure ? '<svg class="lk" viewBox="0 0 24 24"><rect x="6" y="11" width="12" height="9" rx="2"/><path d="M8.5 11V8a3.5 3.5 0 0 1 7 0v3"/></svg>' : ''}</button>${act}</div>`;
  }).join('')}</div><button class="rescan" data-scan>Actualiser</button>`;
  if (on && radios?.canScan) body += cache
    ? `<form class="na masq" data-masque><input name="nom" placeholder="Nom exact du réseau" aria-label="Nom du réseau masqué" maxlength="32" required autocomplete="off" spellcheck="false"><input type="password" name="pw" placeholder="Mot de passe (vide si ouvert)" aria-label="Mot de passe du réseau masqué" autocomplete="off"><button type="button" data-masque-non>Annuler</button><button class="pri" ${busy ? 'disabled' : ''}>${busy ? 'Connexion…' : 'Se connecter'}</button></form>`
    : '<button class="rescan" data-masque-oui>Réseau masqué…</button>';
  // Le rafraîchissement périodique ne doit pas effacer une saisie en cours.
  const avant = [...box.querySelectorAll<HTMLInputElement>('input[name]')].map(i => ({ n: i.name, v: i.value, f: document.activeElement === i }));
  box.innerHTML = head(tg) + body;
  for (const a of avant) { const i = box.querySelector<HTMLInputElement>(`input[name=${a.n}]`); if (i) { i.value = a.v; if (a.f) i.focus(); } }
}

async function loadNets(): Promise<void> {
  if (!app || !radios?.wifi || !radios.canScan) { renderNet(); return; }
  netErr = '';
  void getLiens().then(l => { lien = l.find(x => x.genre === 'wifi'); });
  try { nets = await scanWifi(); } catch (e) { netErr = errText(e); nets = []; }
  if (netView) renderNet();
}

function showNet(v: boolean): void {
  netView = v; $('#qmain').hidden = v; $('#qnet').hidden = !v;
  if (v) { nets = null; openSsid = ''; cache = false; renderNet(); loadNets(); }
}

/** Paramètres rapides : tuiles réelles dans l'appli (Wi-Fi, Bluetooth, mode avion), luminosité et volume. */
export function renderQuick(): void {
  sync();
  $('#tiles').innerHTML = TILES.map(([k, l, g]) => {
    const on = k === 'night' ? S.night : Q[k], dis = disabled(k);
    const more = k === 'wifi' ? '<button class="more" data-more aria-label="Réseaux Wi-Fi"><svg viewBox="0 0 24 24"><path d="M10 7l5 5-5 5"/></svg></button>' : '';
    return `<div class="tile ${on ? 'on' : ''} ${dis ? 'dis' : ''}" title="${esc(dis || l)}"><b><button data-k="${k}" aria-pressed="${on}" aria-label="${l}" ${dis ? 'aria-disabled="true"' : ''}><svg viewBox="0 0 24 24">${g}</svg></button>${more}</b><span>${esc(tileLabel(k, l))}</span></div>`;
  }).join('');
  $<HTMLInputElement>('#qv').value = String(S.vol);
  $('#qvN').textContent = Q.mute ? 'Muet' : S.vol + ' %';
  $('#qm').setAttribute('aria-pressed', String(Q.mute));
  $('#qm').classList.toggle('muted', Q.mute);
  $('#batt').textContent = battText();
  if (netView) renderNet();
}

async function toggle(k: TileKey): Promise<void> {
  if (k === 'night') { S.night = !S.night; saveS(); return; }
  if (k === 'eco' || k === 'dnd') { Q[k] = !Q[k]; return; }
  if (!app) { if (k === 'wifi') showNet(true); else toast(disabled(k)); return; }
  try {
    if (k === 'wifi') {
      if (!radios?.canToggleWifi) { showNet(true); return; }
      radios = await setWifi(!Q.wifi);
    } else if (k === 'bt') {
      radios = await setBluetooth(!Q.bt);
    } else if (k === 'air') {
      const on = !Q.air;
      if (radios?.canToggleWifi) radios = await setWifi(!on);
      if (radios?.bluetooth != null) radios = await setBluetooth(!on).catch(() => radios);
      sync(); Q.air = on;
      return;
    }
  } catch (e) { toast('Réglage impossible', errText(e), 'error'); }
}

/** Bascule mise dans l'état demandé (assistant) ; renvoie la raison si ce n'est pas possible. */
export async function regler(k: QuickKey | 'night', on: boolean): Promise<string | null> {
  if (k === 'mute') { await couperSon(on); return Q.mute === on ? null : 'Le son ne se règle pas sur cet ordinateur.'; }
  if (!app && (k === 'wifi' || k === 'bt' || k === 'air')) return 'Un site ne peut pas y toucher : c’est possible dans Lumen OS installé.';
  if (disabled(k)) return disabled(k) + '.';
  if (k === 'wifi' && !radios?.canToggleWifi) return 'Aucune carte Wi-Fi pilotable sur cet ordinateur.';
  const etat = () => (k === 'night' ? S.night : Q[k]);
  if (etat() !== on) await toggle(k);
  apply(); renderQuick(); renderTray(); refreshApp('settings');
  return etat() === on ? null : 'Le réglage n’a pas pris.';
}
async function couperSon(muet: boolean): Promise<void> {
  if (app) {
    try { const r = await setVolume(undefined, muet); Q.mute = r.muted; S.vol = r.level; } catch (err) { toast('Son impossible à couper', errText(err), 'error'); }
  } else Q.mute = muet;
  apply(); renderQuick(); renderTray();
}

let volTimer: ReturnType<typeof setTimeout> | undefined, volBusy = false, volNext: number | null = null;
/** Envoie le volume au système, au plus une commande à la fois (la dernière valeur gagne). */
async function pushVolume(v: number): Promise<void> {
  if (volBusy) { volNext = v; return; }
  volBusy = true;
  try { const r = await setVolume(v, v > 0 && Q.mute ? false : undefined); Q.mute = r.muted; }
  catch (e) { toast('Volume impossible à régler', errText(e), 'error'); }
  volBusy = false;
  if (volNext !== null) { const n = volNext; volNext = null; pushVolume(n); }
}

/** Nouveau volume (0 à 100), depuis les paramètres rapides ou l'appli Paramètres : le vrai volume dans l'appli. */
export function changeVolume(v: number): void {
  volBouge = Date.now();
  S.vol = v; if (v > 0 && !app) Q.mute = false;
  apply();
  if (app) { clearTimeout(volTimer); volTimer = setTimeout(() => pushVolume(S.vol), 60); }
}

export function initQuick(): void {
  $('#tiles').onclick = async e => {
    const t = e.target as Element;
    if (t.closest('[data-more]')) { showNet(true); return; }
    const b = t.closest<HTMLElement>('[data-k]'); if (!b) return;
    if (b.getAttribute('aria-disabled') === 'true') { toast(disabled(b.dataset.k as TileKey)); return; }
    await toggle(b.dataset.k as TileKey);
    apply(); renderQuick(); renderTray(); refreshApp('settings');
  };
  $('#qnet').addEventListener('click', async e => {
    const t = e.target as Element;
    if (t.closest('[data-back]')) { showNet(false); renderQuick(); return; }
    if (t.closest('[data-scan]')) { nets = null; renderNet(); loadNets(); return; }
    if (t.closest('[data-wt]')) {
      try { radios = await setWifi(!radios?.wifi); } catch (err) { toast('Réglage impossible', errText(err), 'error'); }
      sync(); apply(); renderTray(); nets = null; renderNet(); loadNets(); return;
    }
    if (t.closest('[data-disc]')) {
      busy = openSsid; renderNet();
      try { radios = await disconnectWifi(); } catch (err) { toast('Déconnexion impossible', errText(err), 'error'); }
      busy = ''; openSsid = ''; sync(); renderTray(); loadNets(); return;
    }
    if (t.closest('[data-masque-oui],[data-masque-non]')) { cache = !cache; openSsid = ''; renderNet(); if (cache) $<HTMLInputElement>('#qnet input[name=nom]').focus(); return; }
    const o = t.closest<HTMLElement>('[data-oubli]')?.dataset.oubli;
    if (o) {
      busy = o; renderNet();
      try { radios = await wifiOublier(o); toast('Réseau oublié', `« ${o} » : son mot de passe est effacé de cet ordinateur.`, null); } catch (err) { toast('Impossible d’oublier ce réseau', errText(err), 'error'); }
      busy = ''; openSsid = ''; sync(); renderTray(); loadNets(); return;
    }
    const n = t.closest<HTMLElement>('[data-net]');
    if (n) { openSsid = openSsid === n.dataset.net ? '' : n.dataset.net!; cache = false; renderNet(); $<HTMLInputElement>('#qnet input[name=pw]')?.focus(); }
  });
  $('#qnet').addEventListener('submit', async e => {
    e.preventDefault();
    const f = e.target as HTMLFormElement, val = (n: string) => (f.elements.namedItem(n) as HTMLInputElement | null)?.value, masque = 'masque' in f.dataset, ssid = masque ? val('nom')! : f.dataset.ssid!, pw = val('pw');
    const connu = nets?.some(n => n.ssid === ssid && n.known);
    busy = ssid; renderNet();
    try {
      radios = await connectWifi(ssid, pw, masque);
      toast('Wi-Fi connecté', ssid); openSsid = ''; cache = false;
    } catch (err) {
      toast('Connexion impossible', connu ? 'Son mot de passe a peut-être changé : oubliez ce réseau, puis reconnectez-vous.' : pw || masque ? errText(err) : 'Un mot de passe est sans doute nécessaire.', 'error');
    }
    busy = ''; sync(); renderTray(); loadNets();
  });
  $<HTMLInputElement>('#qb').oninput = e => { setBrightness(+(e.target as HTMLInputElement).value); apply(); };
  const qv = $<HTMLInputElement>('#qv');
  qv.oninput = () => { changeVolume(+qv.value); $('#qvN').textContent = S.vol + ' %'; };
  qv.onchange = () => { saveS(); renderQuick(); play('tick'); };
  $('#qm').onclick = async () => {
    await couperSon(!Q.mute);
    if (!Q.mute) play('tick');
  };
  $('#qo').onclick = () => openApp('settings', 'son');
  $('#qs').onclick = () => openApp('settings');
  // Dans l'appli, l'état réel peut changer ailleurs (touches du clavier, autre appli) : on le relit régulièrement.
  if (app) { refreshReal(); setInterval(() => { if (!document.hidden) refreshReal(); }, 8000); }
}

/** Ouverture du panneau : on revient aux tuiles et on relit l'état réel. */
export function openQuick(): void { if (netView) showNet(false); renderQuick(); refreshReal(); }
