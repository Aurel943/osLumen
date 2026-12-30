/** Géométrie de l'ancrage des fenêtres (fonctions pures, testées). */

/**
 * Zones d'ancrage : moitiés (l, r), plein écran (m), quarts (tl, tr, bl, br),
 * deux tiers + un tiers (l2, r1 / l1, r2) et tiers (c1, c2, c3).
 */
export type Zone = 'l' | 'r' | 'm' | 'tl' | 'tr' | 'bl' | 'br' | 'l2' | 'r1' | 'l1' | 'r2' | 'c1' | 'c2' | 'c3';

export interface Rect { x: number; y: number; w: number; h: number }

/** Fractions du bureau occupées par chaque zone. */
const FR: Record<Zone, [number, number, number, number]> = {
  l: [0, 0, 1 / 2, 1], r: [1 / 2, 0, 1 / 2, 1], m: [0, 0, 1, 1],
  tl: [0, 0, 1 / 2, 1 / 2], tr: [1 / 2, 0, 1 / 2, 1 / 2], bl: [0, 1 / 2, 1 / 2, 1 / 2], br: [1 / 2, 1 / 2, 1 / 2, 1 / 2],
  l2: [0, 0, 2 / 3, 1], r1: [2 / 3, 0, 1 / 3, 1], l1: [0, 0, 1 / 3, 1], r2: [1 / 3, 0, 2 / 3, 1],
  c1: [0, 0, 1 / 3, 1], c2: [1 / 3, 0, 1 / 3, 1], c3: [2 / 3, 0, 1 / 3, 1],
};

/** Dispositions proposées au survol du bouton Agrandir. */
export const LAYOUTS: Zone[][] = [
  ['l', 'r'],
  ['l2', 'r1'],
  ['c1', 'c2', 'c3'],
  ['tl', 'tr', 'bl', 'br'],
];

export const ZONE_NAMES: Record<Zone, string> = {
  l: 'Moitié gauche', r: 'Moitié droite', m: 'Plein écran',
  tl: 'Quart haut gauche', tr: 'Quart haut droit', bl: 'Quart bas gauche', br: 'Quart bas droit',
  l2: 'Deux tiers à gauche', r1: 'Tiers droit', l1: 'Tiers gauche', r2: 'Deux tiers à droite',
  c1: 'Tiers gauche', c2: 'Tiers central', c3: 'Tiers droit',
};

/** Hauteur (en fraction) des coins qui déclenchent un quart le long des bords. */
const CORNER = 0.2;

/** Zone d'ancrage visée quand le pointeur est en (px, py) dans un bureau W×H. */
export function zoneAt(px: number, py: number, W: number, H: number): Zone | null {
  if (px < 8) return py < H * CORNER ? 'tl' : py > H * (1 - CORNER) ? 'bl' : 'l';
  if (px > W - 8) return py < H * CORNER ? 'tr' : py > H * (1 - CORNER) ? 'br' : 'r';
  if (py < 6) return px < W * 0.1 ? 'tl' : px > W * 0.9 ? 'tr' : 'm';
  return null;
}

/** Rectangle occupé par une zone (arrondi au pixel). */
export function zoneRect(z: Zone, W: number, H: number): Rect {
  const [fx, fy, fw, fh] = FR[z];
  const x = Math.round(fx * W), y = Math.round(fy * H);
  return { x, y, w: Math.round((fx + fw) * W) - x, h: Math.round((fy + fh) * H) - y };
}

/** Zone suivante pour un raccourci clavier (Ctrl + Alt + flèche). */
export function nextZone(cur: Zone | null, max: boolean, dir: 'left' | 'right' | 'up' | 'down'): Zone | 'restore' | 'min' {
  switch (dir) {
    case 'left': return cur === 'r' ? 'restore' : cur === 'tr' ? 'tl' : cur === 'br' ? 'bl' : 'l';
    case 'right': return cur === 'l' ? 'restore' : cur === 'tl' ? 'tr' : cur === 'bl' ? 'br' : 'r';
    case 'up': return cur === 'l' ? 'tl' : cur === 'r' ? 'tr' : cur === 'bl' ? 'l' : cur === 'br' ? 'r' : 'm';
    case 'down':
      if (max) return 'restore';
      return cur === 'l' ? 'bl' : cur === 'r' ? 'br' : cur === 'tl' ? 'l' : cur === 'tr' ? 'r' : cur ? 'restore' : 'min';
  }
}


/** Fenêtre qui dépasse de la partie utile `u` de l'écran : rétrécie et ramenée dedans ; null si elle y tient. */
export function contenir(w: Rect, u: Rect): Rect | null {
  const l = Math.min(w.w, u.w), h = Math.min(w.h, u.h);
  const x = Math.max(u.x, Math.min(w.x, u.x + u.w - l)), y = Math.max(u.y, Math.min(w.y, u.y + u.h - h));
  return x === w.x && y === w.y && l === w.w && h === w.h ? null : { x, y, w: l, h };
}
