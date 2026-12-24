/** Modèle de langue de l'assistant (assistant.rs) : facultatif, téléchargé à la demande, sans réseau une fois en place. */
import { emit } from '../core/bus';
import { inTauri } from '../core/env';
import { S, saveS } from '../settings/state';

export interface Modele { id: string; nom: string; avis: string; taille: number; ram: number; ancien: boolean; present: boolean; recu: number }
export interface EtatModeles { possible: boolean; raison: string | null; modeles: Modele[]; memoire: number; libre: number; telecharge: boolean }
export interface Message { role: 'system' | 'user' | 'assistant'; content: string; /** Tout ce qui précède, lui compris, reviendra tel quel : le moteur s'en souvient. */ fixe?: true }

export let MODELES: EtatModeles | null = null;
/** Avancement du téléchargement en cours. */
export let avance: { id: string; recu: number; total: number } | null = null;

const invoke = async <T>(c: string, a?: Record<string, unknown>): Promise<T> => (await import('@tauri-apps/api/core')).invoke<T>(c, a);

export async function lireModeles(): Promise<EtatModeles | null> {
  if (!inTauri()) return null;
  MODELES = await invoke<EtatModeles>('assistant_etat').catch(() => MODELES);
  if (!MODELES?.telecharge) avance = null;
  emit('assistant');
  return MODELES;
}
/** Mémoire de l'ordinateur, en Go ronds. */
export const memoireGo = (e: EtatModeles): number => Math.round(e.memoire / 2 ** 30);
/** Le modèle à prendre ici, si la mémoire suffit : le premier, car le plus gros n'a pas mieux réussi nos essais. */
export const conseille = (e: EtatModeles): Modele | null => e.modeles.find(m => !m.ancien && m.ram <= memoireGo(e)) ?? null;
/** Modèle prêt à répondre, ou null. */
export const modelePret = (): Modele | null => (MODELES?.possible && MODELES.modeles.find(m => m.present && m.id === S.modele)) || null;

export async function telechargerModele(id: string): Promise<void> {
  const m = MODELES?.modeles.find(x => x.id === id);
  avance = { id, recu: m?.recu ?? 0, total: m?.taille ?? 1 }; emit('assistant');
  try { await invoke('assistant_telecharger', { id }); S.modele = id; saveS(); } finally { avance = null; await lireModeles(); }
}
export const suspendreModele = (): Promise<void> => invoke('assistant_suspendre');
export async function supprimerModele(id: string): Promise<void> { try { await invoke('assistant_supprimer', { id }); } finally { await lireModeles(); } }

type Suite = { n: number; texte?: string; fin?: boolean; erreur?: string };
const attente = new Map<number, (s: Suite) => void>(), tot: Suite[] = [];
let ecoute: Promise<void> | null = null;

/** Pose une question ; `dit` reçoit la réponse au fur et à mesure. Lève l'erreur, en français. */
export async function demanderModele(messages: Message[], dit: (texte: string) => void, max = 600, grammaire: string | null = null): Promise<string> {
  const m = modelePret(); if (!m) throw new Error('Aucun modèle n’est installé.');
  ecoute ??= (async () => {
    const { listen } = await import('@tauri-apps/api/event');
    // Une réponse peut commencer avant que son numéro ne soit connu ici : elle attend.
    await listen<Suite>('lumen:assistant', e => { const f = attente.get(e.payload.n); if (f) f(e.payload); else { tot.push(e.payload); if (tot.length > 500) tot.shift(); } });
  })();
  await ecoute;
  const n = await invoke<number>('assistant_demander', { id: m.id, messages, grammaire, max });
  return new Promise((ok, non) => {
    let t = '';
    const recu = (s: Suite) => {
      if (s.texte) { t += s.texte; dit(t); }
      if (s.fin || s.erreur) { attente.delete(n); if (s.erreur) non(new Error(s.erreur)); else ok(t.trim()); }
    };
    attente.set(n, recu);
    for (const s of tot.splice(0)) if (s.n === n) recu(s);
  });
}
/** Charge le modèle et lui fait lire les consignes d'avance : la première vraie question attend moins. */
export function chaufferModele(messages: Message[]): void { if (modelePret()) void demanderModele(messages, () => {}, 0).catch(() => { /* la question dira pourquoi */ }); }
export const taireModele = (): void => { if (inTauri()) void invoke('assistant_taire'); };

export async function initModele(): Promise<void> {
  if (!inTauri()) return;
  await lireModeles();
  const { listen } = await import('@tauri-apps/api/event');
  await listen<{ id: string; recu: number; total: number }>('lumen:modele', e => { avance = e.payload; emit('assistant'); });
}
