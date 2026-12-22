/** Paramètres du matériel (Lumen OS sur Linux) : écrans, Bluetooth, imprimantes. */
import { esc } from '../../core/dom';
import { inTauri } from '../../core/env';
import type { Win } from '../../wm/wm';
import { ask } from '../../wm/dialog';
import { toast } from '../../shell/toast';
import { errText } from '../../system/controls';
import { syncNight } from '../../system/nuit';
import { apply } from '../../settings/apply';

interface Display { name: string; primary: boolean; active: boolean; current: string | null; preferred: string | null; modes: string[]; x: number }
interface BtDevice { mac: string; name: string; paired: boolean; connected: boolean; kind: string }
interface Printer { name: string; default: boolean; ready: boolean }

const H: { displays: Display[]; bt: BtDevice[] | null; scanning: boolean; busy: Set<string>; printers: Printer[] | null; loaded: boolean } =
  { displays: [], bt: null, scanning: false, busy: new Set(), printers: null, loaded: false };

async function call<T>(cmd: string, args?: Record<string, unknown>): Promise<T> {
  const { invoke } = await import('@tauri-apps/api/core');
  return invoke<T>(cmd, args);
}

const screenName = (d: Display, i: number) => /^(eDP|LVDS|DSI)/i.test(d.name) ? 'Écran intégré' : `Écran ${i + 1} (${d.name})`;
const res = (m: string) => m.replace('x', ' × ').replace(/i$/, ' (entrelacé)');
const KIND: Record<string, string> = { 'audio-headset': 'Casque', 'audio-headphones': 'Casque', 'audio-card': 'Enceinte', 'input-mouse': 'Souris', 'input-keyboard': 'Clavier', 'input-gaming': 'Manette', phone: 'Téléphone', computer: 'Ordinateur' };

/** Disposition actuelle, pour pouvoir y revenir. */
function layoutOf(ds: Display[]): [string, string, string | undefined] {
  const on = ds.filter(d => d.active);
  if (on.length === 1) return ['only', on[0].name, undefined];
  const [a, b] = [...on].sort((x, y) => x.x - y.x);
  return a && b ? [a.x === b.x ? 'mirror' : 'extend', a.name, b.name] : ['only', ds[0]?.name ?? '', undefined];
}

export async function hwLoad(w: Win): Promise<void> {
  if (!inTauri() || H.loaded) return;
  H.loaded = true;
  const [d, b, p] = await Promise.all([
    call<Display[]>('displays').catch(() => []),
    call<BtDevice[]>('bt_list').catch(() => null),
    call<Printer[]>('printers').catch(() => null)
  ]);
  H.displays = d; H.bt = b; H.printers = p;
  if (w.el.isConnected) w.refresh!();
}

/** Écrans : résolution et disposition. */
export function displaysSection(): string {
  if (!inTauri()) return '';
  const ds = H.displays, out: string[] = [];
  if (ds.length) {
    out.push('<div class="sg"><h3>Écrans</h3>');
    ds.forEach((d, i) => out.push(`<div class="card"><span>${esc(screenName(d, i))}${d.primary ? '<br><small style="color:var(--mut)">Écran principal</small>' : ''}</span>${d.active
      ? `<select data-res="${esc(d.name)}" aria-label="Résolution de ${esc(screenName(d, i))}">${d.modes.map(m => `<option value="${esc(m)}" ${m === d.current ? 'selected' : ''}>${res(m)}${m === d.preferred ? ' (recommandée)' : ''}</option>`).join('')}</select>`
      : '<small style="color:var(--mut)">Éteint</small>'}</div>`));
    if (ds.length >= 2) {
      const [cur, a, b] = layoutOf(ds), [x, y] = [ds[0].name, ds[1].name];
      const opt = (k: string, label: string, on: boolean) => `<button data-lay="${k}" class="${on ? 'on' : ''}">${label}</button>`;
      out.push(`<div class="card"><span>Plusieurs écrans</span><div class="seg">${opt('extend', 'Étendre', cur === 'extend')}${opt('mirror', 'Dupliquer', cur === 'mirror')}${opt('only:' + x, 'Seulement le 1er', cur === 'only' && a === x)}${opt('only:' + y, 'Seulement le 2e', cur === 'only' && a === y)}</div></div>`);
      void b;
    }
    out.push('</div>');
  }
  return out.join('');
}

/** Appareils : Bluetooth et imprimantes. */
export function devicesSection(): string {
  if (!inTauri()) return '';
  const out: string[] = [];
  if (H.bt) {
    const paired = H.bt.filter(d => d.paired).sort((a, b) => +b.connected - +a.connected), found = H.bt.filter(d => !d.paired);
    out.push('<div class="sg"><h3>Bluetooth</h3>');
    for (const d of paired) {
      const busy = H.busy.has(d.mac), kind = KIND[d.kind] ? KIND[d.kind] + ' · ' : '';
      out.push(`<div class="card"><span>${esc(d.name)}<br><small style="color:var(--mut)">${kind}${busy ? 'Patientez…' : d.connected ? 'Connecté' : 'Associé, non connecté'}</small></span><span class="btns">${busy ? '' : `${d.connected ? `<button data-bt="disconnect" data-mac="${d.mac}">Déconnecter</button>` : `<button data-bt="connect" data-mac="${d.mac}">Connecter</button>`}<button data-bt="remove" data-mac="${d.mac}" data-n="${esc(d.name)}">Oublier</button>`}</span></div>`);
    }
    out.push(`<div class="card"><span>Ajouter un appareil<br><small style="color:var(--mut)">${H.scanning ? 'Recherche pendant 10 secondes…' : 'Mettez le casque, la souris ou la manette en mode association, puis lancez la recherche.'}</small></span><span class="btns"><button data-btscan ${H.scanning ? 'disabled' : ''}>Rechercher</button></span></div>`);
    for (const d of found) {
      const busy = H.busy.has(d.mac);
      out.push(`<div class="card"><span>${esc(d.name)}<br><small style="color:var(--mut)">${busy ? 'Association… acceptez sur l’appareil si demandé' : 'Trouvé à proximité'}</small></span>${busy ? '' : `<span class="btns"><button class="pri" data-bt="pair" data-mac="${d.mac}">Associer</button></span>`}</div>`);
    }
  }
  if (H.bt) out.push('</div>');
  if (H.printers) {
    out.push('<div class="sg"><h3>Imprimantes</h3>');
    for (const p of H.printers) out.push(`<div class="card"><span>${esc(p.name.replace(/_/g, ' '))}<br><small style="color:var(--mut)">${p.default ? 'Par défaut · ' : ''}${p.ready ? 'Prête' : 'Hors service'}</small></span></div>`);
    out.push(`<div class="card"><span>${H.printers.length ? '' : 'Aucune imprimante pour l’instant. Les imprimantes réseau récentes sont souvent trouvées toutes seules. '}Pour en ajouter une à la main :</span><span class="btns"><button data-prn>Ajouter une imprimante…</button></span></div></div>`);
  }
  return out.join('');
}

const refreshDisplays = async (w: Win) => { void syncNight(apply, true); H.displays = await call<Display[]>('displays').catch(() => H.displays); if (w.el.isConnected) w.refresh!(); };

/** Change l'affichage, puis demande s'il convient ; sans réponse en 15 secondes, revient à l'ancien. */
async function changeDisplay(w: Win, args: Record<string, unknown>, back: Record<string, unknown>): Promise<void> {
  try { await call('display_set', args); } catch (e) { toast('Affichage impossible', errText(e), 'error'); return; }
  await refreshDisplays(w);
  let done = false;
  const revert = async () => { if (done) return; done = true; await call('display_set', back).catch(() => {}); await refreshDisplays(w); };
  const o = ask(w.el, 'Garder cet affichage ? Sans réponse, l’ancien revient dans 15 secondes.', null, () => { done = true; }, revert);
  setTimeout(() => { if (o.isConnected) { o.remove(); revert(); } }, 15_000);
}

async function btDo(w: Win, mac: string, action: string): Promise<void> {
  H.busy.add(mac); w.refresh!();
  try {
    await call('bt_action', { mac, action });
    const label: Record<string, string> = { pair: 'Appareil associé et connecté', connect: 'Appareil connecté', disconnect: 'Appareil déconnecté', remove: 'Appareil oublié' };
    toast(label[action] ?? 'Fait');
  } catch (e) { toast('Bluetooth', errText(e), 'error'); }
  H.busy.delete(mac);
  H.bt = await call<BtDevice[]>('bt_list').catch(() => H.bt);
  if (w.el.isConnected) w.refresh!();
}

/** Clic dans les sections du matériel ; renvoie vrai s'il a été traité. */
export function hwClick(w: Win, t: HTMLElement): boolean {
  const d = t.dataset;
  if (d.lay) {
    const back = layoutOf(H.displays), [k, only] = d.lay.split(':');
    const a = only ?? H.displays.find(x => x.primary)?.name ?? H.displays[0].name, b = H.displays.find(x => x.name !== a)?.name;
    changeDisplay(w, { layout: k, a, b: k === 'only' ? null : b, mode: null }, { layout: back[0], a: back[1], b: back[2] ?? null, mode: null });
    return true;
  }
  if (d.bt && d.mac) {
    if (d.bt === 'remove') ask(w.el, `Oublier « ${d.n} » ? Il faudra l’associer de nouveau pour l’utiliser.`, null, () => btDo(w, d.mac!, 'remove'));
    else btDo(w, d.mac, d.bt);
    return true;
  }
  if ('btscan' in d) {
    H.scanning = true; w.refresh!();
    call<BtDevice[]>('bt_scan').then(v => { H.bt = v; }, e => toast('Recherche impossible', errText(e), 'error'))
      .finally(() => { H.scanning = false; if (w.el.isConnected) w.refresh!(); });
    return true;
  }
  if ('prn' in d) { call('printer_setup').catch(e => toast('Ouverture impossible', errText(e), 'error')); return true; }
  return false;
}

/** Choix d'une résolution dans la liste. */
export function hwChange(w: Win, t: HTMLElement): boolean {
  const name = t.dataset.res; if (!name) return false;
  const d = H.displays.find(x => x.name === name); if (!d) return true;
  changeDisplay(w, { layout: 'resolution', a: name, b: null, mode: (t as HTMLSelectElement).value }, { layout: 'resolution', a: name, b: null, mode: d.current });
  return true;
}
