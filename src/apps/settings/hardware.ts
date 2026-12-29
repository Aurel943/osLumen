/** Paramètres du matériel (Lumen OS sur Linux) : écrans, Bluetooth, imprimantes. */
import { esc } from '../../core/dom';
import { inTauri } from '../../core/env';
import type { Win } from '../../wm/wm';
import { ask } from '../../wm/dialog';
import { toast } from '../../shell/toast';
import { errText } from '../../system/controls';
import { syncNight } from '../../system/nuit';
import { apply } from '../../settings/apply';
import { choixDe, dims, double, essayer, tailles, type Display } from '../../system/ecran';

interface BtDevice { mac: string; name: string; paired: boolean; connected: boolean; kind: string }
interface Printer { name: string; default: boolean; ready: boolean }

const H: { displays: Display[]; bt: BtDevice[] | null; scanning: boolean; busy: Set<string>; printers: Printer[] | null; loaded: boolean; /** Écran dont la taille personnalisée est en cours de saisie. */ perso: string | null } =
  { displays: [], bt: null, scanning: false, busy: new Set(), printers: null, loaded: false, perso: null };

async function call<T>(cmd: string, args?: Record<string, unknown>): Promise<T> {
  const { invoke } = await import('@tauri-apps/api/core');
  return invoke<T>(cmd, args);
}

const screenName = (d: Display, i: number) => /^(eDP|LVDS|DSI)/i.test(d.name) ? 'Écran intégré' : d.virtuel && H.displays.length === 1 ? 'Écran de la machine virtuelle' : `Écran ${i + 1} (${d.name})`;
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
  if (!inTauri()) return;
  const [d, b, p] = await Promise.all([
    call<Display[]>('displays').catch(() => []),
    call<BtDevice[]>('bt_list').catch(() => null),
    call<Printer[]>('printers').catch(() => null)
  ]);
  H.displays = d; H.bt = b; H.printers = p; H.loaded = true;
  if (w.el.isConnected) w.refresh!();
}

/** Résolution d'un écran : automatique, une de la liste, ou n'importe quelle taille. */
function resChoix(d: Display, nom: string): string {
  const c = choixDe(d.name), cur = H.perso === d.name ? 'perso' : c, [forme, autres] = tailles(d);
  const opt = (v: string, t: string) => `<option value="${esc(v)}" ${v === cur ? 'selected' : ''}>${esc(t)}</option>`;
  const liste = (l: string[]) => l.map(m => opt(m, res(m))).join(''), pref = d.preferred ?? d.modes[0] ?? '';
  const ici = c !== 'auto' && c !== 'fin' && !forme.includes(c) && !autres.includes(c) ? opt(c, res(c)) : '';
  const [w, h] = dims(d.current ?? pref);
  return `<select data-res="${esc(d.name)}" aria-label="Résolution : ${esc(nom)}">${opt('auto', `Automatique (${res(pref)})`)}${d.virtuel ? opt('fin', `Écran très fin (${res(double(d))})`) : ''}${opt('perso', 'Personnalisée…')}${ici}
    <optgroup label="À la forme de l’écran">${liste(forme)}</optgroup>${autres.length ? `<optgroup label="Autres formes">${liste(autres)}</optgroup>` : ''}</select>`
    + (H.perso === d.name ? `<form class="pinf" data-resf="${esc(d.name)}"><input type="number" name="w" min="640" max="8192" value="${w}" required aria-label="Largeur en pixels"><input type="number" name="h" min="480" max="8192" value="${h}" required aria-label="Hauteur en pixels"><button class="pri">Essayer</button></form>` : '');
}

/** Écrans : résolution et disposition. */
export function displaysSection(): string {
  if (!inTauri()) return '';
  const ds = H.displays, out: string[] = [];
  if (ds.length) {
    out.push('<div class="sg"><h3>Écrans</h3>');
    ds.forEach((d, i) => out.push(`<div class="card"><span>${esc(screenName(d, i))}<br><small style="color:var(--mut)">${d.virtuel ? 'Automatique : suit la taille de la fenêtre. Image floue ou pixelisée sur un Mac : choisissez « Écran très fin »' : d.primary && ds.length > 1 ? 'Écran principal' : d.current ? `Affiche ${res(d.current)}` : ''}</small></span>${d.active
      ? resChoix(d, screenName(d, i))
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
      out.push(`<div class="card"><span>${esc(d.name)}<br><small style="color:var(--mut)">${busy ? 'Association… acceptez sur l’appareil s’il le demande' : 'Trouvé à proximité'}</small></span>${busy ? '' : `<span class="btns"><button class="pri" data-bt="pair" data-mac="${d.mac}">Associer</button></span>`}</div>`);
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

/** Les écrans ont changé d'eux-mêmes : relit la liste, sans effacer une taille en cours de saisie. */
export function hwRefresh(w: Win): void { if (H.loaded && !H.perso) void refreshDisplays(w); }

/** Change l'affichage, puis demande s'il convient ; sans réponse en 15 secondes, revient à l'ancien. */
async function changeDisplay(w: Win, poser: () => Promise<{ garder: () => void; annuler: () => Promise<void> }>): Promise<void> {
  let c: Awaited<ReturnType<typeof poser>>;
  try { c = await poser(); } catch (e) { toast('Affichage impossible', errText(e), 'error'); await refreshDisplays(w); return; }
  await refreshDisplays(w);
  let done = false;
  const revert = async () => { if (done) return; done = true; await c.annuler(); await refreshDisplays(w); };
  const o = ask(w.el, 'Garder cet affichage ? Sans réponse, l’ancien revient dans 15 secondes.', null, () => { done = true; c.garder(); }, revert);
  // Même si Paramètres a été fermé entre-temps : seul « OK » garde le nouvel affichage.
  setTimeout(() => { o.remove(); void revert(); }, 15_000);
}

/** Codes de l'association : à taper sur l'appareil, à comparer, ou à saisir ici. Rend de quoi arrêter l'écoute. */
async function suivreCodes(w: Win, mac: string): Promise<() => void> {
  const nom = H.bt?.find(d => d.mac === mac)?.name ?? 'l’appareil', { listen } = await import('@tauri-apps/api/event');
  let boite: HTMLElement | null = null;
  const dire = (code: string | null) => { boite = null; void call('bt_reponse', { mac, code }).catch(() => { /* association déjà finie */ }); };
  const stop = await listen<{ genre: string; code: string }>('lumen:bt', ({ payload: { genre, code } }) => {
    boite?.remove(); boite = null;
    // Paramètres fermé entre-temps : la question se pose sur le bureau.
    const host = w.el.isConnected ? w.el : document.body, non = () => dire(null);
    if (genre === 'montrer') boite = ask(host, `Tapez ${code} sur « ${nom} », puis Entrée. Cette question se fermera toute seule.`, null, () => { boite = null; }, non, 'C’est fait');
    else if (genre === 'comparer') boite = ask(host, `« ${nom} » affiche-t-il le code ${code} ?`, null, () => dire(''), non, 'Oui, le même');
    else if (genre === 'chiffres' || genre === 'texte') boite = ask(host, `Code de « ${nom} » : celui qu’il affiche, ou celui de sa notice (souvent 0000 ou 1234)`, '', v => dire(v), non, 'Associer');
  });
  return () => { stop(); boite?.remove(); };
}

async function btDo(w: Win, mac: string, action: string): Promise<void> {
  H.busy.add(mac); w.refresh!();
  const fini = action === 'pair' ? await suivreCodes(w, mac) : null;
  try {
    if (fini) await call('bt_pair', { mac }); else await call('bt_action', { mac, action });
    const label: Record<string, string> = { pair: 'Appareil associé et connecté', connect: 'Appareil connecté', disconnect: 'Appareil déconnecté', remove: 'Appareil oublié' };
    toast(label[action] ?? 'Fait');
  } catch (e) { toast('Bluetooth', errText(e), 'error'); }
  finally { fini?.(); }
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
    void changeDisplay(w, async () => {
      await call('display_set', { layout: k, a, b: k === 'only' ? null : b });
      return { garder: () => { /* rien à enregistrer */ }, annuler: () => call<void>('display_set', { layout: back[0], a: back[1], b: back[2] ?? null }).catch(() => { /* écran débranché */ }) };
    });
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
  if ('prn' in d) {
    // De retour dans Lumen, l'imprimante ajoutée est dans la liste.
    call('printer_setup').then(() => addEventListener('focus', () => void call<Printer[]>('printers').then(p => { H.printers = p; if (w.el.isConnected) w.refresh!(); }).catch(() => { /* service arrêté */ }), { once: true }), e => toast('Ouverture impossible', errText(e), 'error'));
    return true;
  }
  return false;
}

/** Choix d'une résolution dans la liste. */
export function hwChange(w: Win, t: HTMLElement): boolean {
  const name = t.dataset.res; if (!name) return false;
  const d = H.displays.find(x => x.name === name); if (!d) return true;
  const c = (t as HTMLSelectElement).value;
  H.perso = c === 'perso' ? name : null;
  w.refresh!();
  if (H.perso) w.body.querySelector<HTMLInputElement>('[data-resf] input')?.select();
  else void changeDisplay(w, () => essayer(d, c));
  return true;
}
/** Taille personnalisée d'un écran. */
export function hwSubmit(w: Win, f: HTMLFormElement): void {
  const d = H.displays.find(x => x.name === f.dataset.resf); if (!d) return;
  // Nombres pairs : beaucoup d'écrans refusent les autres.
  const n = (k: string) => +(f.elements.namedItem(k) as HTMLInputElement).value & ~1;
  H.perso = null;
  void changeDisplay(w, () => essayer(d, `${n('w')}x${n('h')}`));
}
