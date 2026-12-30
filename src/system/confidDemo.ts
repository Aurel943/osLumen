/** Exemple du site : applis et heures imaginaires, un navigateur ne voit pas ce que font les autres programmes. */
import type { Quoi, Usage, Vue } from './confid';

export const NOMS: Record<string, string> = { 'demo.visio': 'Visio (exemple)', 'demo.jeu': 'Jeu de cartes (exemple)', 'demo.dictee': 'Dictée (exemple)' };
const MIN = 60_000, H = 60 * MIN;
let t0 = 0, vide = false;
const coupes: Record<string, Quoi[]> = {};
function journal(): Usage[] {
  t0 ||= Date.now();
  const u = (app: string, quoi: Quoi, il_y_a: number, duree: number): Usage => ({ app, quoi, debut: t0 - il_y_a, fin: t0 - il_y_a + duree, vif: false });
  return [u('demo.dictee', 'micro', 27 * H, 6 * MIN), u('demo.jeu', 'reseau', 25 * H, 40 * MIN), u('demo.visio', 'camera', 3 * H, 33 * MIN), u('demo.visio', 'micro', 3 * H, 33 * MIN), u('demo.visio', 'reseau', 3 * H + MIN, 35 * MIN), u('demo.jeu', 'reseau', 50 * MIN, 12 * MIN)];
}
const protegees: Record<string, string[]> = {};
export function proteger(app: string, d: string[] | null): void { if (d) protegees[app] = d; else delete protegees[app]; }
let cam = false;
export const vue = (): Vue => ({ journal: vide ? [] : journal(), coupes: structuredClone(coupes), protegees: structuredClone(protegees), camera_coupee: cam, camera: true });
export const couperCamera = (oui: boolean): void => { cam = oui; };
export const effacer = (): void => { vide = true; };
export function couper(app: string, q: Quoi, oui: boolean): void { const l = new Set(coupes[app]); if (oui) l.add(q); else l.delete(q); if (l.size) coupes[app] = [...l]; else delete coupes[app]; }
