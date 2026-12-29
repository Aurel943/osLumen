/** Couleurs lisibles, quelle que soit la couleur d'accentuation choisie. Couleurs « #rrggbb » partout. */
type RVB = [number, number, number];
export const estCouleur = (c: unknown): c is string => typeof c === 'string' && /^#[0-9a-f]{6}$/i.test(c);
const rvb = (c: string): RVB => { const n = parseInt(c.slice(1), 16); return [n >> 16 & 255, n >> 8 & 255, n & 255]; };
const hexa = (v: number[]): string => '#' + v.map(x => Math.round(Math.min(255, Math.max(0, x))).toString(16).padStart(2, '0')).join('');
const lum = (c: string): number => { const [r, g, b] = rvb(c).map(v => v / 255).map(v => v <= .04045 ? v / 12.92 : ((v + .055) / 1.055) ** 2.4); return .2126 * r + .7152 * g + .0722 * b; };
/** Contraste entre deux couleurs, de 1 (pareilles) à 21 (noir sur blanc). */
export const contraste = (a: string, b: string): number => { const [x, y] = [lum(a), lum(b)]; return (Math.max(x, y) + .05) / (Math.min(x, y) + .05); };
/** Mélange, `p` de la première. */
const melange = (a: string, b: string, p: number): string => { const x = rvb(a), y = rvb(b); return hexa(x.map((v, i) => v * p + y[i] * (1 - p))); };

/** Texte posé sur une couleur : blanc, ou foncé quand le blanc s'y perd (contraste sous 3). Même règle dans apparence.rs. */
export const surAccent = (c: string): string => (contraste('#ffffff', c) < 3 ? '#1b1d21' : '#ffffff');

/** Fond le plus proche des couleurs vives (--win2) et texte (--ink) de styles/base.css. */
const fonds = (sombre: boolean, fort: boolean): [string, string] => (fort ? (sombre ? ['#151515', '#ffffff'] : ['#ececec', '#000000']) : sombre ? ['#292b30', '#eef0f3'] : ['#f0f1f4', '#1b1d21']);
/** Rapproche `c` de la couleur du texte, juste assez pour atteindre ce contraste avec le fond. */
function ecarter(c: string, depart: number, min: number, sombre: boolean, fort: boolean): string {
  const [fond, encre] = fonds(sombre, fort);
  for (let p = depart; p > 0; p -= .05) { const m = melange(c, encre, p); if (contraste(m, fond) >= min) return m; }
  return encre;
}
/** Accent des boutons et des bascules : la couleur choisie, à peine changée si elle se confond avec les fenêtres. */
export const accentVisible = (c: string, sombre: boolean, fort = false): string => ecarter(c, 1, 1.6, sombre, fort);
/** Accent employé comme texte (--act). */
export const accentTexte = (c: string, sombre: boolean, fort = false): string => ecarter(c, sombre ? .8 : .55, 4.5, sombre, fort);

/** « #rrggbb » → teinte (0 à 360), saturation et clarté (0 à 100). */
export function versTSC(c: string): RVB {
  const [r, g, b] = rvb(c).map(v => v / 255), M = Math.max(r, g, b), m = Math.min(r, g, b), d = M - m, l = (M + m) / 2;
  const t = !d ? 0 : M === r ? ((g - b) / d + 6) % 6 : M === g ? (b - r) / d + 2 : (r - g) / d + 4;
  return [t * 60, d ? d / (1 - Math.abs(2 * l - 1)) * 100 : 0, l * 100];
}
export function depuisTSC([t, s, c]: RVB): string {
  const l = c / 100, a = s / 100 * Math.min(l, 1 - l), f = (n: number) => { const k = (n + t / 30) % 12; return (l - a * Math.max(-1, Math.min(k - 3, 9 - k, 1))) * 255; };
  return hexa([f(0), f(8), f(4)]);
}
/** Couleur tapée : « ff7a59 », « #F75 »… ; null si ce n'en est pas une. */
export function lireCouleur(t: string): string | null {
  const m = /^#?([0-9a-f]{3}|[0-9a-f]{6})$/i.exec(t.trim())?.[1].toLowerCase();
  return m ? '#' + (m.length === 3 ? [...m].map(x => x + x).join('') : m) : null;
}
