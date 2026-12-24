/** Rectangle de recadrage : calculs purs, en pixels de l'image. */
export interface Cadre { x: number; y: number; w: number; h: number }
const borne = (v: number, a: number, b: number) => Math.max(a, Math.min(b, v));

/** Plus grand rectangle centré qui a ces proportions (0 : toute l'image). */
export function centrer(W: number, H: number, ratio: number): Cadre {
  if (!ratio) return { x: 0, y: 0, w: W, h: H };
  const w = Math.min(W, H * ratio), h = w / ratio;
  return { x: (W - w) / 2, y: (H - h) / 2, w, h };
}
/** Déplace le cadre (« m ») ou tire un bord ou un coin (« n », « se »…), sans sortir de l'image ; `ratio` garde les proportions. */
export function tirer(c: Cadre, p: string, dx: number, dy: number, W: number, H: number, ratio = 0, mini = 16): Cadre {
  if (p === 'm') return { ...c, x: borne(c.x + dx, 0, W - c.w), y: borne(c.y + dy, 0, H - c.h) };
  let g = c.x, d = c.x + c.w, a = c.y, b = c.y + c.h;
  if (p.includes('w')) g = borne(g + dx, 0, d - mini);
  if (p.includes('e')) d = borne(d + dx, g + mini, W);
  if (p.includes('n')) a = borne(a + dy, 0, b - mini);
  if (p.includes('s')) b = borne(b + dy, a + mini, H);
  if (!ratio) return { x: g, y: a, w: d - g, h: b - a };
  // Proportions gardées : le côté opposé reste en place, et l'image borne la taille.
  const haut = p.includes('n'), gauche = p.includes('w'), seulV = p === 'n' || p === 's';
  const mw = gauche ? c.x + c.w : W - c.x, mh = haut ? c.y + c.h : H - c.y;
  const l = borne(seulV ? (b - a) * ratio : d - g, Math.min(mini, mw), Math.min(mw, mh * ratio)), t = l / ratio;
  return { x: gauche ? c.x + c.w - l : c.x, y: haut ? c.y + c.h - t : c.y, w: l, h: t };
}
/** Pixels entiers, dans l'image. */
export function entier(c: Cadre, W: number, H: number): Cadre {
  const x = borne(Math.round(c.x), 0, W - 1), y = borne(Math.round(c.y), 0, H - 1);
  return { x, y, w: borne(Math.round(c.w), 1, W - x), h: borne(Math.round(c.h), 1, H - y) };
}
