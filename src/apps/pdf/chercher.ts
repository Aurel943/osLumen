/** Recherche dans le texte d'une page de PDF (logique pure, testée). */
import { plier } from '../../fs/texte';

/** Texte d'une page : les bouts donnés par pdf.js mis bout à bout, et la place de chacun. */
export interface Texte { t: string; debuts: number[] }
export interface Bout { str: string; hasEOL?: boolean }
/** Occurrence dans la page n, du caractère a au caractère b (exclu) de son texte. */
export interface Hit { n: number; a: number; b: number }

export function assembler(bouts: Bout[]): Texte {
  let t = '';
  const debuts: number[] = [];
  for (const x of bouts) { debuts.push(t.length); t += x.str + (x.hasEOL ? '\n' : ''); }
  return { t, debuts };
}

/** Texte plié ; `pos[i]` : place dans l'original (null : la même, le cas courant, pour ne rien garder en mémoire). */
export interface Plie { f: string; pos: number[] | null }

const vus = new Map<string, string>();
/** Un caractère sans accent ni majuscule, apostrophes et tirets ramenés aux plus simples. */
function signe(c: string): string {
  let r = vus.get(c);
  if (r === undefined) {
    r = /[’‘ʼ]/.test(c) ? "'" : /[‐‑]/.test(c) ? '-' : plier(c);
    vus.set(c, r);
  }
  return r;
}

export function plierPage(t: string): Plie {
  let f = '', i = 0, memes = true;
  const pos: number[] = [];
  for (const c of t) {
    // Trait d'union conditionnel : visible seulement en fin de ligne.
    const x = c === '\u00ad' ? (t[i + 1] === '\n' ? '-' : '') : signe(c);
    if (x.length !== 1 || c.length !== 1) memes = false;
    f += x;
    for (let k = 0; k < x.length; k++) pos.push(i);
    i += c.length;
  }
  return { f, pos: memes ? null : pos };
}

/** Expression qui trouve q même à cheval sur deux lignes, mot coupé par un tiret compris ; null si q est vide. */
export function motif(q: string): RegExp | null {
  const s = plierPage(q.trim()).f.replace(/\s+/g, ' ');
  if (!s) return null;
  const l = [...s].map(c => c === ' ' ? '\\s+' : c === '-' ? '-\\n?' : c.replace(/[.*+?^${}()|[\]\\/]/g, '\\$&'));
  return new RegExp(l.join('(?:-\\n)?'), 'gu');
}

export function trouver(n: number, texte: string, p: Plie, re: RegExp): Hit[] {
  const out: Hit[] = [];
  for (const m of p.f.matchAll(re)) {
    const d = m.index, e = d + m[0].length - 1;
    if (!p.pos) { out.push({ n, a: d, b: e + 1 }); continue; }
    const z = p.pos[e];
    out.push({ n, a: p.pos[d], b: z + (texte.codePointAt(z)! > 0xffff ? 2 : 1) });
  }
  return out;
}

/** Parties de chaque bout que couvre une occurrence : [bout, début, fin]. */
export function morceaux(x: Texte, bouts: number[], a: number, b: number): [number, number, number][] {
  // Dernier bout qui commence avant a, par dichotomie.
  let lo = 0, hi = x.debuts.length;
  while (lo < hi) { const m = (lo + hi) >> 1; if (x.debuts[m] <= a) lo = m + 1; else hi = m; }
  const out: [number, number, number][] = [];
  for (let i = Math.max(0, lo - 1); i < x.debuts.length && x.debuts[i] < b; i++) {
    const d = Math.max(0, a - x.debuts[i]), f = Math.min(bouts[i], b - x.debuts[i]);
    if (d < f) out.push([i, d, f]);
  }
  return out;
}
