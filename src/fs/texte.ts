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

/** Ce qu'une zone de texte perd d'un fichier, à lui rendre à l'enregistrement : fins de ligne (Windows : « \r\n ») et marque UTF-8. */
export interface Forme { fin: '\n' | '\r\n' | '\r'; bom: boolean }
export function formeTexte(b: Uint8Array, t: string): Forme {
  const win = t.match(/\r\n/g)?.length ?? 0, unix = (t.match(/\n/g)?.length ?? 0) - win, mac = t.match(/\r(?!\n)/g)?.length ?? 0;
  return { fin: win > unix && win >= mac ? '\r\n' : mac > unix ? '\r' : '\n', bom: b[0] === 0xef && b[1] === 0xbb && b[2] === 0xbf };
}
export const rendreForme = (t: string, f: Forme): string => (f.bom ? '\ufeff' : '') + (f.fin === '\n' ? t : t.replace(/\n/g, f.fin));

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

/** Passage de `texte` où se trouvent tous les mots de q (l'expression exacte d'abord), ou null. Même règle que contenu.rs. */
export function passage(path: string[], texte: string, q: string): { path: string[]; before: string; hit: string; after: string } | null {
  const s = plier(q.trim()).replace(/\s+/g, ' ');
  if (s.length < 3) return null;
  // Texte plié et, pour chacun de ses caractères, sa place dans l'original.
  const t = texte.slice(0, 200_000).replace(/\s+/g, ' ').trim();
  let f = '';
  const pos: number[] = [];
  let i = 0;
  for (const c of t) { const x = plier(c); f += x; for (let k = 0; k < x.length; k++) pos.push(i); i += c.length; }
  let p = f.indexOf(s), n = s.length;
  if (p < 0) {
    const mots = s.split(' '), nom = plier(path.join('/')), l = mots.map(m => f.indexOf(m));
    if (l.some((x, k) => x < 0 && !nom.includes(mots[k]))) return null;
    const k = l.findIndex(x => x >= 0);
    if (k < 0) return null;
    p = l[k]; n = mots[k].length;
  }
  const a = pos[p], b = p + n < pos.length ? pos[p + n] : t.length;
  let d = Math.max(0, a - 45);
  if (d) { const e = t.slice(d, a).indexOf(' '); if (e >= 0) d += e + 1; }
  return { path, before: (d ? '…' : '') + t.slice(d, a), hit: t.slice(a, b), after: t.slice(b, b + 90) + (b + 90 < t.length ? '…' : '') };
}
