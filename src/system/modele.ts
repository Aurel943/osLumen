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

type Suite = { n: number; texte?: string; fin?: boolean; erreur?: string; /** La carte graphique est en cause. */ panne?: boolean };
class PanneCarte extends Error {}
const attente = new Map<number, (s: Suite) => void>(), tot: Suite[] = [];
let ecoute: Promise<void> | null = null;

export interface Carte { nom: string; memoire: number; integree: boolean }
export interface Mesure { lecture: number; ecriture: number; juste: boolean }
/** Meilleure carte graphique que le moteur saurait employer ; null : aucune (ou pas encore cherchée). */
export let CARTE: Carte | null = null;
/** Mesure en cours sur cet ordinateur. */
export let compare = false;
let cherchee = false;
export async function lireCarte(): Promise<void> {
  if (!inTauri() || cherchee) return;
  cherchee = true;
  CARTE = (await invoke<Carte[]>('assistant_cartes').catch(() => []))[0] ?? null;
  emit('assistant');
}
/** La carte peut-elle contenir le modèle entier, et de quoi réfléchir ? */
export const tientSur = (m: Modele, c: Carte): boolean => c.memoire >= m.taille * 1.1 + 6e8;
/** Temps d'une question courante, en secondes : une centaine de jetons à lire, une soixantaine à écrire. */
const temps = (m: Mesure): number => 100 / m.lecture + 60 / m.ecriture;
/** Combien de fois plus vite sur la carte ; 0 si elle n'y arrive pas ou répond faux. */
export const gain = (cpu: Mesure, carte: Mesure | null): number => { const g = carte?.juste ? temps(cpu) / temps(carte) : 0; return Number.isFinite(g) ? g : 0; };
/** Essaie le modèle sur le processeur puis sur la carte, et garde la carte seulement si elle fait gagner du temps. Renvoie le gain. */
export async function essayerCarte(): Promise<number> {
  const m = modelePret(), c = CARTE; if (!m || !c) throw new Error('Il faut un modèle installé et une carte graphique.');
  compare = true; emit('assistant');
  try {
    const g = gain(...await invoke<[Mesure, Mesure | null]>('assistant_comparer', { id: m.id }));
    S.carte = g >= 1.2 ? m.id : ''; saveS();
    return g;
  } finally { compare = false; emit('assistant'); }
}
/** Le modèle employé tourne-t-il sur la carte ? Le choix vaut pour le modèle mesuré : un plus gros peut ne pas y tenir. */
export const surCarte = (): boolean => !!S.carte && S.carte === modelePret()?.id;
export function quitterCarte(): void { S.carte = ''; saveS(); emit('assistant'); }

/** Pose une question ; `dit` reçoit la réponse au fur et à mesure. Lève l'erreur, en français. */
export async function demanderModele(messages: Message[], dit: (texte: string) => void, max = 600, grammaire: string | null = null): Promise<string> {
  if (compare) throw new Error('Le modèle est en cours de mesure : réessayez dans un instant.');
  let commence = false;
  const suivre = (t: string) => { commence = true; dit(t); };
  try { return await poser(messages, suivre, max, grammaire); } catch (e) {
    // La carte n'a pas suivi (mémoire prise par un jeu, pilote en panne) : le processeur prend le relais, pour de bon.
    if (!(e instanceof PanneCarte)) throw e;
    quitterCarte(); emit('carte:panne');
    if (commence) throw e;
    return poser(messages, dit, max, grammaire);
  }
}
async function poser(messages: Message[], dit: (texte: string) => void, max: number, grammaire: string | null): Promise<string> {
  const m = modelePret(); if (!m) throw new Error('Aucun modèle n’est installé.');
  ecoute ??= (async () => {
    const { listen } = await import('@tauri-apps/api/event');
    // Une réponse peut commencer avant que son numéro ne soit connu ici : elle attend.
    await listen<Suite>('lumen:assistant', e => { const f = attente.get(e.payload.n); if (f) f(e.payload); else { tot.push(e.payload); if (tot.length > 500) tot.shift(); } });
  })();
  await ecoute;
  const n = await invoke<number>('assistant_demander', { id: m.id, messages, grammaire, max, carte: surCarte() });
  return new Promise((ok, non) => {
    let t = '';
    const recu = (s: Suite) => {
      if (s.texte) { t += s.texte; dit(t); }
      if (s.fin || s.erreur) { attente.delete(n); if (s.erreur) non(s.panne ? new PanneCarte(s.erreur) : new Error(s.erreur)); else ok(t.trim()); }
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
