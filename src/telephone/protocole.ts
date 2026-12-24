/**
 * Lien entre un téléphone et l'ordinateur, sur le réseau de la maison (serveur : `telephone.rs`).
 *
 * La page est servie en http ordinaire : personne ne peut donner de certificat à une adresse locale. Tout ce qui passe
 * ensuite est donc chiffré ici (ChaCha20-Poly1305), avec une clé que seul le QR code contient : elle est après le « # »
 * de l'adresse, que les navigateurs n'envoient jamais. Quelqu'un qui écoute le Wi-Fi ne voit ni les fichiers ni les textes.
 *
 * Message : 12 octets tirés au hasard, puis le contenu scellé : longueur du JSON (4 octets), JSON, données.
 * La réponse est liée à sa demande : on ne peut pas en rejouer une autre.
 */
import { chacha20poly1305 } from '@noble/ciphers/chacha.js';

export interface Message { json: Record<string, unknown>; data: Uint8Array }
/** Taille d'un morceau de fichier. */
export const MORCEAU = 1 << 20;
const VIDE = new Uint8Array();

export function emballer({ json, data }: Message): Uint8Array {
  const j = new TextEncoder().encode(JSON.stringify(json)), o = new Uint8Array(4 + j.length + data.length);
  new DataView(o.buffer).setUint32(0, j.length); o.set(j, 4); o.set(data, 4 + j.length);
  return o;
}
export function deballer(o: Uint8Array): Message {
  const n = new DataView(o.buffer, o.byteOffset, o.byteLength).getUint32(0);
  if (4 + n > o.length) throw new Error('message abîmé');
  return { json: JSON.parse(new TextDecoder().decode(o.subarray(4, 4 + n))) as Message['json'], data: o.subarray(4 + n) };
}
const lien = (demande: Uint8Array | null): Uint8Array => (demande ? new Uint8Array([114, ...demande]) : new Uint8Array([113]));
/** `demande` : les 12 octets de la demande, pour une réponse. */
export function sceller(cle: Uint8Array, m: Message, demande: Uint8Array | null = null, sel = crypto.getRandomValues(new Uint8Array(12))): Uint8Array {
  const c = chacha20poly1305(cle, sel, lien(demande)).encrypt(emballer(m)), o = new Uint8Array(12 + c.length);
  o.set(sel); o.set(c, 12); return o;
}
export const ouvrirMessage = (cle: Uint8Array, o: Uint8Array, demande: Uint8Array | null = null): Message =>
  deballer(chacha20poly1305(cle, o.subarray(0, 12), lien(demande)).decrypt(o.subarray(12)));

/** Clé écrite dans l'adresse (base64url) ; null si l'adresse est incomplète. */
export function lireCle(s: string): Uint8Array | null {
  try { const b = Uint8Array.from(atob(s.replace(/-/g, '+').replace(/_/g, '/')), c => c.charCodeAt(0)); return b.length === 32 ? b : null; } catch { return null; }
}

/** Une demande et sa réponse : par le réseau, ou d'une page à l'autre sur le site de démonstration. */
export type Echange = (json: Record<string, unknown>, data?: Uint8Array) => Promise<Message>;
export class Coupe extends Error { constructor() { super('la connexion avec l’ordinateur est terminée'); } }

export function parReseau(cle: Uint8Array): Echange {
  return async (json, data = VIDE) => {
    const m = sceller(cle, { json, data });
    let dernier: unknown;
    for (let essai = 0; essai < 3; essai++) {
      let r: Response;
      try { r = await fetch('m', { method: 'POST', body: m as BodyInit, cache: 'no-store' }); }
      catch (e) { dernier = e; await new Promise(ok => setTimeout(ok, 700 * (essai + 1))); continue; }
      if (r.status === 403 || r.status === 410) throw new Coupe();
      if (!r.ok) throw new Error(`réponse ${r.status}`);
      const rep = ouvrirMessage(cle, new Uint8Array(await r.arrayBuffer()), m.subarray(0, 12));
      if (rep.json.erreur) throw new Error(String(rep.json.erreur));
      return rep;
    }
    throw dernier instanceof Error && dernier.name !== 'TypeError' ? dernier : new Coupe();
  };
}
