/** Textes du Bloc-notes pas encore enregistrés, gardés pour être retrouvés après un plantage ou une coupure (clé « brouillons »). */
import { store } from '../../core/store';
import type { Path } from '../../fs';
import type { Forme } from '../../fs/texte';

export interface Draft { path: Path | null; text: string; at: number; /** Fins de ligne et marque du fichier d'origine. */ forme?: Forme }
type All = Record<string, Draft>;
/** Au-delà, un texte n'est pas gardé : le stockage du navigateur est limité. */
const MAX = 1_000_000;
/** Brouillons repris par une fenêtre ouverte. */
const owned = new Set<string>();

const all = (): All => { const v = store.get<All>('brouillons', {}); return v && typeof v === 'object' && !Array.isArray(v) ? v : {}; };
const same = (a: Path | null, b: Path | null): boolean => (a?.join('/') ?? null) === (b?.join('/') ?? null);

export const newDraftId = (): string => { const id = Date.now().toString(36) + Math.random().toString(36).slice(2, 7); owned.add(id); return id; };
/** Renvoie false si le texte est trop long ou le stockage plein. */
export function keepDraft(id: string, d: Draft): boolean {
  if (d.text.length > MAX) { dropDraft(id); return false; }
  return store.set('brouillons', { ...all(), [id]: d });
}
export function dropDraft(id: string): void {
  const a = all(); if (!(id in a)) return;
  delete a[id];
  if (Object.keys(a).length) store.set('brouillons', a); else store.remove('brouillons');
}
/** Fenêtre fermée : son brouillon, s'il en reste un, pourra être repris. */
export const releaseDraft = (id: string): void => { owned.delete(id); };
/** Brouillon laissé par une session interrompue pour ce fichier (null : texte jamais enregistré). */
export function adoptDraft(path: Path | null): [string, Draft] | null {
  const f = Object.entries(all()).find(([id, d]) => !owned.has(id) && typeof d?.text === 'string' && same(d.path, path));
  if (f) owned.add(f[0]);
  return f ?? null;
}
/** Brouillons qu'aucune fenêtre n'a repris. */
export const orphans = (): Draft[] => Object.entries(all()).filter(([id, d]) => !owned.has(id) && typeof d?.text === 'string').map(([, d]) => d);
