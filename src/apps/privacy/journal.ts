/** Mise en forme du journal de confidentialité (fonctions pures). */
import type { Usage } from '../../system/confid';

export const heure = (t: number): string => new Date(t).toLocaleTimeString('fr-FR', { hour: 'numeric', minute: '2-digit' });
/** « 14:02 – 14:35 », « 14:02 » pour un usage bref, « depuis 14:02 » s'il continue. */
export const plage = (u: Usage): string => (u.vif ? `depuis ${heure(u.debut)}` : u.fin - u.debut < 60_000 ? heure(u.debut) : `${heure(u.debut)} – ${heure(u.fin)}`);
export function duree(ms: number): string { const m = Math.round(ms / 60_000); return m < 1 ? 'moins d’une minute' : m < 60 ? `${m} min` : `${Math.floor(m / 60)} h ${String(m % 60).padStart(2, '0')}`; }
export function jour(t: number, n = Date.now()): string {
  const j = Math.round((new Date(n).setHours(0, 0, 0, 0) - new Date(t).setHours(0, 0, 0, 0)) / 86_400_000);
  return j <= 0 ? 'Aujourd’hui' : j === 1 ? 'Hier' : new Date(t).toLocaleDateString('fr-FR', { weekday: 'long', day: 'numeric', month: 'long' }).replace(/^./, c => c.toUpperCase());
}
/** Usages du plus récent au plus ancien, rangés par jour. */
export function parJour(l: Usage[], n = Date.now()): [string, Usage[]][] {
  const m = new Map<string, Usage[]>();
  for (const u of [...l].sort((a, b) => b.debut - a.debut)) { const j = jour(u.debut, n); m.set(j, [...m.get(j) ?? [], u]); }
  return [...m];
}
