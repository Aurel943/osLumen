/** Places des icônes du bureau dans une grille (fonctions pures, testées). */
export type Case = [col: number, ligne: number];
const id = ([c, l]: Case): string => `${c},${l}`;

/** Une place pour chaque icône : celle qui est gardée si elle existe à l'écran et qu'elle est libre, sinon la première case libre, colonne par colonne. */
export function placer(cles: string[], gardees: Record<string, Case>, cols: number, lignes: number): Map<string, Case> {
  const out = new Map<string, Case>(), pris = new Set<string>();
  for (const k of cles) {
    const p = gardees[k];
    if (p && p[0] >= 0 && p[1] >= 0 && p[0] < cols && p[1] < lignes && !pris.has(id(p))) { out.set(k, p); pris.add(id(p)); }
  }
  let n = 0;
  for (const k of cles) {
    if (out.has(k)) continue;
    let p: Case;
    do { p = [Math.floor(n / lignes), n % lignes]; n++; } while (pris.has(id(p)));
    out.set(k, p); pris.add(id(p));
  }
  return out;
}

/** Déplace un groupe d'icônes de (dc, dl) cases ; celles qui tombent sur une case prise vont à la plus proche case libre. */
export function deplacer(places: Map<string, Case>, groupe: string[], dc: number, dl: number, cols: number, lignes: number): Map<string, Case> {
  const out = new Map([...places].filter(([k]) => !groupe.includes(k))), pris = new Set([...out.values()].map(id));
  // Le groupe reste entier : il s'arrête au bord au lieu de se tasser.
  const g = groupe.map(k => places.get(k)!).filter(Boolean);
  if (!g.length) return places;
  const cs = g.map(p => p[0]), ls = g.map(p => p[1]);
  dc = Math.max(-Math.min(...cs), Math.min(cols - 1 - Math.max(...cs), dc));
  dl = Math.max(-Math.min(...ls), Math.min(lignes - 1 - Math.max(...ls), dl));
  for (const k of groupe) {
    const p = places.get(k); if (!p) continue;
    const but: Case = [p[0] + dc, p[1] + dl];
    let ici: Case | null = null, d = Infinity;
    for (let c = 0; c < cols; c++) for (let l = 0; l < lignes; l++) {
      const e = (c - but[0]) ** 2 + (l - but[1]) ** 2;
      if (e < d && !pris.has(id([c, l]))) { d = e; ici = [c, l]; }
    }
    // Bureau plein : l'icône garde sa case.
    ici ??= p; out.set(k, ici); pris.add(id(ici));
  }
  return out;
}

/** Icône voisine dans la direction d'une flèche. */
export function voisine(places: Map<string, Case>, de: string, touche: string): string | null {
  const p = places.get(de); if (!p) return null;
  let but: string | null = null, d = Infinity;
  for (const [k, q] of places) {
    const x = q[0] - p[0], y = q[1] - p[1];
    const [avance, ecart] = touche === 'ArrowRight' ? [x, y] : touche === 'ArrowLeft' ? [-x, y] : touche === 'ArrowDown' ? [y, x] : [-y, x];
    if (avance <= 0) continue;
    const n = avance + Math.abs(ecart) * 3;
    if (n < d) { d = n; but = k; }
  }
  return but;
}
