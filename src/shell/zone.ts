/**
 * Applis de l'ordinateur qui restent ouvertes sans fenêtre (Discord, Steam, Telegram…) : leur icône à droite de la barre
 * des tâches (`zone_cmd.rs`). Clic : montrer l'appli ; clic droit : son menu, avec de quoi la quitter. Session Lumen OS seulement.
 */
import { $, esc } from '../core/dom';
import { on } from '../core/bus';
import { inTauri } from '../core/env';
import { pres } from '../settings/barre';
import { echelle } from '../system/extwin';
import { existe, icoAppli, nomAppli } from './applis';
import { letterIco } from '../system/launcher';
import { menu, type MenuItem } from './contextmenu';
import { toast } from './toast';

export interface Icone { id: string; titre: string; /** Appli installée, ou « exe:programme ». */ app: string | null; image: string | null; /** Demande l'attention. */ attention: boolean }
export interface Entree { id: number; titre: string; actif: boolean; coche: boolean | null; sep: boolean; enfants: Entree[] }

/** Icônes visibles d'un coup ; les autres sont derrière un bouton. */
const VUES = 4;
let ZONE: Icone[] = [];
async function call<T>(cmd: string, args?: Record<string, unknown>): Promise<T> { const { invoke } = await import('@tauri-apps/api/core'); return invoke<T>(cmd, args); }

export const nomIcone = (i: Icone): string => (i.app && !i.app.startsWith('exe:') && nomAppli('x:' + i.app)) || i.titre || i.app?.replace(/^exe:/, '') || 'Appli sans nom';
/** L'icône de l'appli elle-même quand on la connaît : celles qu'elles envoient sont souvent blanches, invisibles sur une barre claire. */
function dessin(i: Icone, s: number): string {
  const a = i.app && 'x:' + i.app;
  return a && existe(a) ? icoAppli(a, s, i.image) : i.image ? `<span class="ico ext" style="width:${s}px;height:${s}px"><img src="${esc(i.image)}" alt="" draggable="false"></span>` : letterIco(nomIcone(i), s);
}
/** Combien d'icônes montrer : un bouton « autres » ne se justifie pas pour une seule. */
export const partage = <T>(l: T[], max = VUES): [T[], T[]] => (l.length <= max + 1 ? [l, []] : [l.slice(0, max), l.slice(max)]);

/** Menu d'une appli, tel qu'elle le donne ; un sous-menu s'ouvre à la place du premier. */
export function entrees(l: Entree[], choisir: (e: Entree) => void, ouvrir: (l: Entree[]) => void): MenuItem[] {
  return l.filter(e => e.sep || e.titre).map((e): MenuItem => e.sep ? '-'
    : [e.titre + (e.enfants.length ? ' ›' : ''), () => (e.enfants.length ? ouvrir(e.enfants) : choisir(e)), { off: !e.actif, ...(e.coche === null ? {} : { on: e.coche }) }]);
}

function lieu(b: HTMLElement): { x: number; y: number; dessus?: boolean } { return pres(b.getBoundingClientRect()); }
async function montrerMenu(i: Icone, b: HTMLElement): Promise<void> {
  const p = lieu(b), erreur = () => toast(`${nomIcone(i)} ne répond pas`, 'Vous pouvez l’arrêter depuis le Moniteur système.', 'error');
  const l = await call<Entree[]>('zone_menu', { id: i.id }).catch(() => null);
  if (!l?.length) { erreur(); return; }
  const ouvrir = (v: Entree[]) => menu(p.x, p.y, entrees(v, e => void call('zone_choisir', { id: i.id, entree: e.id }).catch(erreur), s => setTimeout(() => ouvrir(s))), p.dessus);
  ouvrir(l);
}
async function activer(i: Icone, b: HTMLElement): Promise<void> {
  const r = b.getBoundingClientRect(), k = echelle();
  const fait = await call<boolean>('zone_activer', { id: i.id, x: Math.round(r.left * k), y: Math.round(r.top * k) }).catch(() => false);
  if (!fait) await montrerMenu(i, b);
}

function dessiner(): void {
  const z = $('#zone'), [vues, autres] = partage(ZONE);
  z.hidden = !ZONE.length;
  const html = (i: Icone) => { const n = nomIcone(i) + (i.titre && i.titre !== nomIcone(i) ? ` : ${i.titre}` : ''); return `<button data-z="${esc(i.id)}" class="${i.attention ? 'att' : ''}" title="${esc(n)}" aria-label="${esc(n)}">${dessin(i, 18)}</button>`; };
  const neuf = vues.map(html).join('') + (autres.length ? `<button data-plus class="${autres.some(i => i.attention) ? 'att' : ''}" title="Autres applis ouvertes (${autres.length})" aria-label="Autres applis ouvertes (${autres.length})" aria-haspopup="menu"><svg viewBox="0 0 24 24"><path d="M7 14l5-5 5 5"/></svg></button>` : '');
  if (z.dataset.html !== neuf) { z.dataset.html = neuf; z.innerHTML = neuf; }
}

export async function initZone(): Promise<void> {
  if (!inTauri()) return;
  const z = $('#zone');
  const de = (e: Event) => { const b = (e.target as Element).closest<HTMLElement>('button'), i = ZONE.find(x => x.id === b?.dataset.z); return { b, i }; };
  z.onclick = e => {
    const { b, i } = de(e); if (!b) return;
    if (i) { void activer(i, b); return; }
    const p = lieu(b);
    menu(p.x, p.y, partage(ZONE)[1].map((x): MenuItem => [nomIcone(x), () => void montrerMenu(x, b), { ic: dessin(x, 18) }]), p.dessus);
  };
  z.oncontextmenu = e => { e.preventDefault(); e.stopPropagation(); const { b, i } = de(e); if (b && i) void montrerMenu(i, b); };
  const { listen } = await import('@tauri-apps/api/event');
  await listen<Icone[]>('lumen:zone', e => { ZONE = e.payload; dessiner(); });
  ZONE = await call<Icone[]>('zone_liste').catch(() => []);
  dessiner(); on('applis', dessiner);
}
