/** Caractères spéciaux : lecture des fichiers texte quel que soit leur encodage, et noms de fichiers valides partout. */

/**
 * Texte d'un fichier : UTF-8 (avec ou sans BOM), UTF-16 (avec BOM), sinon Windows-1252 / Latin-1,
 * l'encodage des anciens documents français (é, è, à, ç, €, œ…).
 */
export function decoderTexte(b: Uint8Array): string {
  if (b[0] === 0xef && b[1] === 0xbb && b[2] === 0xbf) return new TextDecoder('utf-8').decode(b.subarray(3));
  if (b[0] === 0xff && b[1] === 0xfe) return new TextDecoder('utf-16le').decode(b.subarray(2));
  if (b[0] === 0xfe && b[1] === 0xff) return new TextDecoder('utf-16be').decode(b.subarray(2));
  try { return new TextDecoder('utf-8', { fatal: true }).decode(b); }
  catch { return new TextDecoder('windows-1252').decode(b); }
}

const INTERDITS = /[/\\:*?"<>|\u0000-\u001f\u007f]/u;

/**
 * Raison pour laquelle un nom de fichier ou de dossier n'est pas accepté, ou null s'il convient.
 * Les accents, espaces, apostrophes, emojis… sont acceptés ; pas les caractères refusés par Windows ou macOS.
 */
export function nomRefuse(nom: string): string | null {
  const n = nom.normalize('NFC');
  if (!n.trim()) return 'le nom est vide';
  if (n === '.' || n === '..') return 'nom réservé';
  const c = n.match(INTERDITS)?.[0];
  if (c) return c.charCodeAt(0) < 32 || c.charCodeAt(0) === 127 ? 'caractère invisible non autorisé' : `le caractère « ${c} » n’est pas autorisé (interdits : / \\ : * ? " < > |)`;
  if (/[ .]$/.test(n)) return 'le nom ne peut pas finir par un espace ou un point';
  if (/^(con|prn|aux|nul|com\d|lpt\d)(\..*)?$/i.test(n)) return 'nom réservé par Windows';
  if (new TextEncoder().encode(n).length > 255) return 'nom trop long';
  return null;
}

/** Même nom à la normalisation Unicode près (macOS enregistre « é » en deux caractères). */
export const memeNom = (a: string, b: string): boolean => a.normalize('NFC') === b.normalize('NFC');

/** Texte pour comparer une recherche : sans accents ni majuscules (« ete » trouve « Été », « oe » trouve « œ »). */
export const plier = (s: string): string =>
  s.normalize('NFD').replace(/\p{M}/gu, '').replace(/œ/g, 'oe').replace(/Œ/g, 'OE').replace(/æ/g, 'ae').replace(/Æ/g, 'AE').toLowerCase();
