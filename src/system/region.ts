/** Clavier, langue et fuseau horaire (session Lumen OS sur Linux). Ailleurs, ce sont ceux de l'appareil. */
import { inTauri } from '../core/env';
import { S } from '../settings/state';

export type Kind = 'langue' | 'fuseau' | 'clavier' | 'heure-auto' | 'heure';
export interface Region { layout: string; variant: string; lang: string; langs: string[]; timezone: string; system: boolean; /** Heure réglée par Internet ; null : impossible ici. */ ntp: boolean | null; /** Heure vérifiée. */ sync: boolean }

async function call<T>(cmd: string, args?: Record<string, unknown>): Promise<T> {
  const { invoke } = await import('@tauri-apps/api/core');
  return invoke<T>(cmd, args);
}
export const getRegion = (): Promise<Region | null> => (inTauri() ? call<Region | null>('region_get').catch(() => null) : Promise.resolve(null));

/** Claviers proposés : « disposition:variante » (noms de XKB). */
export const KEYBOARDS: [string, string][] = [
  ['fr:', 'Français (AZERTY)'], ['fr:oss', 'Français (AZERTY, caractères étendus)'], ['fr:azerty', 'Français (AZERTY, norme AFNOR)'], ['fr:mac', 'Français (Macintosh)'],
  ['fr:bepo', 'Français (BÉPO)'], ['be:', 'Belge (AZERTY)'], ['ch:fr', 'Suisse romand (QWERTZ)'], ['ca:', 'Canadien français (QWERTY)'], ['ca:multix', 'Canadien multilingue'],
  ['us:', 'Anglais, États-Unis (QWERTY)'], ['us:intl', 'Anglais international (touches mortes)'], ['gb:', 'Anglais, Royaume-Uni'], ['de:', 'Allemand (QWERTZ)'], ['ch:', 'Suisse allemand (QWERTZ)'], ['at:', 'Autrichien'],
  ['es:', 'Espagnol'], ['latam:', 'Espagnol, Amérique latine'], ['it:', 'Italien'], ['pt:', 'Portugais'], ['br:', 'Portugais, Brésil'], ['nl:', 'Néerlandais'],
  ['dk:', 'Danois'], ['no:', 'Norvégien'], ['se:', 'Suédois'], ['fi:', 'Finnois'], ['pl:', 'Polonais'], ['cz:', 'Tchèque'], ['hu:', 'Hongrois'], ['ro:', 'Roumain'], ['tr:', 'Turc'],
  ['us:dvorak', 'Dvorak'], ['us:colemak', 'Colemak']
];

export function setKeyboard(k: string): Promise<void> {
  const [layout, variant] = k.split(':');
  return call('keyboard_set', { layout, variant: variant ?? '' });
}
export const setSystemRegion = (kind: Kind, value: string, extra?: string): Promise<void> => call('system_region_set', { kind, value, extra: extra ?? null });

/** « fr_CA.UTF-8 » → « français canadien » ; null si le nom est inconnu. */
export function langName(l: string): string | null {
  const m = /^([a-z]{2,3})_([A-Z]{2})\.UTF-8$/.exec(l); if (!m) return null;
  try {
    const n = new Intl.DisplayNames(['fr'], { type: 'language', fallback: 'none' }).of(m[1]), p = new Intl.DisplayNames(['fr'], { type: 'region', fallback: 'none' }).of(m[2]);
    return n && p ? `${n[0].toUpperCase()}${n.slice(1)} (${p})` : null;
  } catch { return null; }
}

/** Au démarrage : le clavier choisi, avant de taper le mot de passe. */
export function initRegion(): void { if (inTauri() && S.kbd) setKeyboard(S.kbd).catch(() => { /* hors de la session Lumen OS */ }); }
