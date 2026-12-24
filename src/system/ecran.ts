/** Écrans de la session Lumen OS : résolution et taille de l'affichage suivent l'écran, ou la fenêtre d'une machine virtuelle. */
import { inTauri } from '../core/env';
import { emit, on } from '../core/bus';
import { S, saveS } from '../settings/state';
import { apply } from '../settings/apply';
import { toast } from '../shell/toast';
import { isSession, zoomConseille } from './controls';
import { syncNight } from './nuit';

export interface Display { name: string; primary: boolean; active: boolean; current: string | null; preferred: string | null; modes: string[]; x: number; /** Écran d'une machine virtuelle : toute taille lui convient. */ virtuel: boolean; echelle: boolean }
interface Suivi { ecrans: Display[]; branches: string[] }

/** « 1920x1080i » → [1920, 1080]. */
export const dims = (m: string): [number, number] => { const r = /^(\d+)x(\d+)/.exec(m); return r ? [+r[1], +r[2]] : [0, 0]; };
/** Tailles courantes, proposées en plus dans une machine virtuelle. */
const COURANTES = ['1280x720', '1280x800', '1366x768', '1440x900', '1600x900', '1680x1050', '1920x1080', '1920x1200', '2560x1440', '2560x1600', '2880x1800', '3840x2160'];

/** Résolutions à proposer, de la plus grande à la plus petite : d'abord celles de la forme de l'écran, puis les autres. */
export function tailles(d: Display): [string[], string[]] {
  const [pw, ph] = dims(d.preferred ?? d.modes[0] ?? '');
  const l = [...new Set([...d.modes, ...(d.virtuel ? COURANTES : []), ...(d.current ? [d.current] : [])])]
    .filter(m => { const [w, h] = dims(m); return m === d.current || m === d.preferred || (w >= 800 && h >= 600 && !m.endsWith('i')); })
    .sort((a, b) => { const [w, h] = dims(a), [x, y] = dims(b); return x * y - w * h || x - w; });
  const forme = (m: string) => { const [w, h] = dims(m); return !ph || Math.abs(w / h / (pw / ph) - 1) < .012; };
  return [l.filter(forme), l.filter(m => !forme(m))];
}

/** Taille « écran très fin » d'une machine virtuelle : le double, sauf si elle annonce déjà tous les pixels. */
export function double(d: Display): string { const p = d.preferred ?? d.modes[0] ?? '', [w, h] = dims(p); return Math.min(w, h) >= 1600 || Math.max(w, h) > 4096 ? p : `${w * 2}x${h * 2}`; }

/** Choix à l'essai (« Garder cet affichage ? ») : il passe avant celui qui est enregistré. */
const essais = new Map<string, string>();
export const choixDe = (nom: string): string => essais.get(nom) ?? S.ecrans[nom] ?? 'auto';
const choix = (): Record<string, string> => ({ ...S.ecrans, ...Object.fromEntries(essais) });

async function invoquer<T>(cmd: string, args: Record<string, unknown>): Promise<T> { return (await import('@tauri-apps/api/core')).invoke<T>(cmd, args); }

let actif = false, enCours = false, encore = false;
/** Remet les écrans et la taille de l'affichage en accord avec les choix. Appels rapprochés : un seul de plus à la fin. */
export async function suivreEcrans(): Promise<void> {
  if (!actif) return;
  if (enCours) { encore = true; return; }
  enCours = true;
  try {
    do {
      encore = false;
      const s = await invoquer<Suivi>('ecrans_suivre', { choix: choix() }).catch(() => null);
      if (s?.branches.length) toast('Écran branché', 'Il prolonge le bureau vers la droite. Pour changer : Paramètres › Écran.');
      await suivreTaille(s?.ecrans ?? []);
    } while (encore);
  } finally { enCours = false; }
  emit('ecrans');
}
async function suivreTaille(l: Display[]): Promise<void> {
  const p = l.find(d => d.primary && d.active) ?? l.find(d => d.active);
  const z = p?.virtuel && choixDe(p.name) === 'fin' ? 200 : await zoomConseille();
  if (!z) return;
  // Réglages d'avant ce choix : automatique seulement si rien ne change à l'écran.
  if (S.zoomAuto === null) { S.zoomAuto = S.zoom === z; saveS(); }
  if (S.zoomAuto && S.zoom !== z) { S.zoom = z; saveS(); apply(); }
}

/** Essaie une résolution ; `garder` l'enregistre, `annuler` remet l'ancienne. */
export async function essayer(d: Display, c: string): Promise<{ garder: () => void; annuler: () => Promise<void> }> {
  const avant = choixDe(d.name), taille = d.current;
  essais.set(d.name, c);
  try { await invoquer('ecran_choisir', { nom: d.name, choix: c }); } catch (e) { essais.delete(d.name); throw e; }
  await suivreEcrans();
  return {
    garder: () => { essais.delete(d.name); S.ecrans = { ...S.ecrans, [d.name]: c }; saveS(); },
    annuler: async () => {
      essais.delete(d.name);
      // Vrai écran en « auto » : la taille qu'il avait, qui n'est pas toujours celle qu'il conseille.
      await invoquer('ecran_choisir', { nom: d.name, choix: avant === 'auto' && taille ? taille : avant }).catch(() => { /* écran débranché */ });
      await suivreEcrans();
    }
  };
}

export async function initEcran(): Promise<void> {
  if (!inTauri() || !await isSession()) return;
  actif = true;
  let t = 0;
  const { listen } = await import('@tauri-apps/api/event');
  // Fenêtre de la machine virtuelle redimensionnée à la souris : une seule adaptation, quand elle s'arrête.
  await listen('lumen:ecrans', () => { clearTimeout(t); t = window.setTimeout(() => { void syncNight(apply, true); void suivreEcrans(); }, 350); });
  on('session', () => void suivreEcrans()); // Écran branché pendant le verrouillage.
  await suivreEcrans();
}
