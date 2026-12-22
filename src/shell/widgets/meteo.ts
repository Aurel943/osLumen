/**
 * Météo du widget : prévisions d'Open-Meteo (service libre, sans compte ni clé) pour la ville choisie.
 * Seules les coordonnées de cette ville sont envoyées. Le dernier résultat est gardé pour l'affichage hors ligne.
 */
import { store } from '../../core/store';

export interface Ville { name: string; region: string; lat: number; lon: number }
export interface Jour { date: string; code: number; min: number; max: number }
export interface Meteo { t: number; temp: number; code: number; jours: Jour[] }

const VILLE = 'meteo.ville', DERNIERE = 'meteo.derniere';
/** Au-delà, les prévisions sont redemandées (si le réseau répond). */
export const FRAIS_MS = 30 * 60_000;

/** Texte et pictogramme (glyphe simple) des codes météo de l'OMM. */
export function decrire(code: number): [string, string] {
  if (code === 0) return ['Ensoleillé', '☀'];
  if (code === 1) return ['Plutôt ensoleillé', '🌤'];
  if (code === 2) return ['Éclaircies', '⛅'];
  if (code === 3) return ['Couvert', '☁'];
  if (code === 45 || code === 48) return ['Brouillard', '🌫'];
  if (code >= 51 && code <= 57) return ['Bruine', '🌦'];
  if ((code >= 61 && code <= 67) || (code >= 80 && code <= 82)) return ['Pluie', '🌧'];
  if ((code >= 71 && code <= 77) || code === 85 || code === 86) return ['Neige', '🌨'];
  if (code >= 95) return ['Orage', '⛈'];
  return ['Inconnu', '·'];
}

export const getVille = (): Ville | null => store.get<Ville | null>(VILLE, null);
export function setVille(v: Ville | null): void { store.set(VILLE, v); store.set(DERNIERE, null); }
export const derniere = (): Meteo | null => store.get<Meteo | null>(DERNIERE, null);

type Fetch = (url: string) => Promise<{ ok: boolean; json(): Promise<unknown> }>;
const net: Fetch = u => fetch(u);

/** Villes correspondant au nom tapé (en français). */
export async function chercherVilles(nom: string, f: Fetch = net): Promise<Ville[]> {
  const q = nom.trim(); if (q.length < 2) return [];
  const r = await f(`https://geocoding-api.open-meteo.com/v1/search?count=6&language=fr&format=json&name=${encodeURIComponent(q)}`);
  if (!r.ok) throw new Error('recherche indisponible');
  const d = await r.json() as { results?: { name: string; admin1?: string; country?: string; latitude: number; longitude: number }[] };
  return (d.results ?? []).map(x => ({ name: x.name, region: [x.admin1, x.country].filter(Boolean).join(', '), lat: x.latitude, lon: x.longitude }));
}

/** Réponse d'Open-Meteo → météo du widget (null si elle est incomplète). */
export function lire(d: unknown, now = Date.now()): Meteo | null {
  const o = d as { current?: { temperature_2m?: number; weather_code?: number }; daily?: { time?: string[]; weather_code?: number[]; temperature_2m_min?: number[]; temperature_2m_max?: number[] } };
  const c = o?.current, j = o?.daily;
  if (typeof c?.temperature_2m !== 'number' || typeof c.weather_code !== 'number' || !j?.time) return null;
  const jours = j.time.map((date, i) => ({ date, code: j.weather_code?.[i] ?? -1, min: Math.round(j.temperature_2m_min?.[i] ?? NaN), max: Math.round(j.temperature_2m_max?.[i] ?? NaN) }))
    .filter(x => Number.isFinite(x.min) && Number.isFinite(x.max));
  return { t: now, temp: Math.round(c.temperature_2m), code: c.weather_code, jours };
}

/** Prévisions de la ville choisie : celles gardées si elles sont récentes, sinon demandées au réseau. */
export async function meteo(force = false, f: Fetch = net, now = Date.now()): Promise<Meteo | null> {
  const v = getVille(); if (!v) return null;
  const old = derniere();
  if (!force && old && now - old.t < FRAIS_MS) return old;
  try {
    const r = await f(`https://api.open-meteo.com/v1/forecast?latitude=${v.lat}&longitude=${v.lon}&current=temperature_2m,weather_code&daily=weather_code,temperature_2m_max,temperature_2m_min&timezone=auto&forecast_days=4`);
    if (!r.ok) return old;
    const m = lire(await r.json(), now);
    if (m) store.set(DERNIERE, m);
    return m ?? old;
  } catch { return old; } // hors ligne : on garde la dernière
}
