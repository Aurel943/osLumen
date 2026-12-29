/** Pilotes du matériel (session Lumen OS) : appareils qui n'en ont pas, pilote officiel NVIDIA, pilotes plus récents. */
import { inTauri } from '../core/env';
import { store } from '../core/store';
import { toast } from '../shell/toast';
import { errText, isLive, isSession } from './controls';

export interface Appareil { id: string; nom: string; genre: 'reseau' | 'affichage' | 'son'; pilote: string; marche: boolean }
export interface EtatPilotes { appareils: Appareil[]; nvidia: '' | 'pret' | 'cle' | 'echec' | null; recents: boolean; redemarrer: boolean; modifiable: boolean }
export type ActionPilote = 'nvidia' | 'libre' | 'recents';

/** `code` : à taper au redémarrage, quand le démarrage sécurisé doit accepter le pilote NVIDIA. */
export const P: { etat: EtatPilotes | null; enCours: ActionPilote | ''; code: string; change: boolean } = { etat: null, enCours: '', code: '', change: false };

async function call<T>(cmd: string, args?: Record<string, unknown>): Promise<T> {
  const { invoke } = await import('@tauri-apps/api/core');
  return invoke<T>(cmd, args);
}

export async function lirePilotes(): Promise<void> {
  if (!inTauri() || !(await isSession())) return;
  P.etat = await call<EtatPilotes | null>('pilotes_etat').catch(() => null);
}

export const enPanne = (e: EtatPilotes | null): Appareil[] => e?.appareils.filter(a => !a.marche) ?? [];
const EFFET = { reseau: 'pas de réseau par cette carte', affichage: 'affichage de base, plus lent', son: 'pas de son par cette carte' };
export const effet = (a: Appareil): string => EFFET[a.genre];

export async function changerPilote(action: ActionPilote): Promise<void> {
  if (P.enCours) return;
  P.enCours = action;
  try {
    P.code = (await call<string | null>('pilotes_action', { action })) ?? '';
    P.change = true;
    if (P.code) toast('Une étape au redémarrage', `Notez ce code : ${P.code}. Les explications sont dans Paramètres › Mises à jour › Pilotes.`, 'notif', ['settings', 'maj']);
    else toast('Pilotes prêts', 'Ils serviront au prochain redémarrage.', 'notif', ['settings', 'maj']);
  } catch (e) { toast('Pilotes non changés', errText(e), 'error'); }
  P.enCours = '';
  await lirePilotes();
}

/** Prévient une fois par appareil sans pilote, puis si le pilote NVIDIA officiel n'a pas pu servir. */
export async function surveillerPilotes(): Promise<void> {
  await lirePilotes();
  const l = enPanne(P.etat), vu = store.get<string[]>('pilotes', []), neuf = l.filter(a => !vu.includes(a.id + a.nom));
  const nv = P.etat?.nvidia === 'echec', deja = vu.includes('nvidia');
  if (neuf.length) toast('Un appareil n’a pas son pilote', `${neuf.map(a => `${a.nom} : ${effet(a)}`).join(' ; ')}. Cliquez pour voir quoi faire.`, 'notif', ['settings', 'maj']);
  if (nv && !deja) toast('Pilote NVIDIA remplacé', 'Le pilote officiel n’a pas démarré : Lumen utilise le pilote libre. Cliquez pour en savoir plus.', 'notif', ['settings', 'maj']);
  // Réparé puis de nouveau en panne : prévenu de nouveau.
  const n = [...l.map(a => a.id + a.nom), ...(nv ? ['nvidia'] : [])];
  if (n.join() !== vu.join()) store.set('pilotes', n);
}

export async function initPilotes(): Promise<void> {
  if (!inTauri() || !(await isSession())) return;
  setTimeout(() => void surveillerPilotes(), (await isLive()) ? 20_000 : 60_000);
}
