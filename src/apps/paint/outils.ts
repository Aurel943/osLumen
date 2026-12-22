/** Outils géométriques de Dessin (logique pure, testée). */
export type Shape = 'line' | 'arrow' | 'rect' | 'oval';
export interface Pt { x: number; y: number }

/** Avec Maj : trait à 45° près, carré ou cercle. */
export function constrain(a: Pt, b: Pt, s: Shape): Pt {
  const dx = b.x - a.x, dy = b.y - a.y;
  if (s === 'rect' || s === 'oval') { const m = Math.max(Math.abs(dx), Math.abs(dy)); return { x: a.x + Math.sign(dx || 1) * m, y: a.y + Math.sign(dy || 1) * m }; }
  const t = Math.round(Math.atan2(dy, dx) / (Math.PI / 4)) * (Math.PI / 4), d = Math.hypot(dx, dy);
  return { x: a.x + Math.cos(t) * d, y: a.y + Math.sin(t) * d };
}

/** Pot de peinture : remplit la zone de couleur proche autour du point. Renvoie false s'il n'y a rien à changer. */
export function fill(img: { data: Uint8ClampedArray; width: number; height: number }, x: number, y: number, rgb: [number, number, number], tol = 40): boolean {
  const { data, width: w, height: h } = img;
  x = Math.floor(x); y = Math.floor(y);
  if (x < 0 || y < 0 || x >= w || y >= h) return false;
  const o = (y * w + x) * 4, r0 = data[o], g0 = data[o + 1], b0 = data[o + 2];
  if (r0 === rgb[0] && g0 === rgb[1] && b0 === rgb[2]) return false;
  const seen = new Uint8Array(w * h);
  const ok = (i: number) => !seen[i] && Math.abs(data[i * 4] - r0) <= tol && Math.abs(data[i * 4 + 1] - g0) <= tol && Math.abs(data[i * 4 + 2] - b0) <= tol;
  const stack = [y * w + x];
  while (stack.length) {
    const i = stack.pop()!; if (!ok(i)) continue;
    const row = Math.floor(i / w) * w;
    let a = i, b = i;
    while (a > row && ok(a - 1)) a--;
    while (b < row + w - 1 && ok(b + 1)) b++;
    let up = false, down = false;
    for (let k = a; k <= b; k++) {
      seen[k] = 1;
      const p = k * 4; data[p] = rgb[0]; data[p + 1] = rgb[1]; data[p + 2] = rgb[2]; data[p + 3] = 255;
      const u = k >= w && ok(k - w), d = k < w * (h - 1) && ok(k + w);
      if (u && !up) stack.push(k - w);
      if (d && !down) stack.push(k + w);
      up = u; down = d;
    }
  }
  return true;
}

export const hexRgb = (c: string): [number, number, number] => [1, 3, 5].map(i => parseInt(c.slice(i, i + 2), 16)) as [number, number, number];
