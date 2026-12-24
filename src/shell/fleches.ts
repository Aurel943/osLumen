/** Élément voisin dans la direction d'une flèche, d'après les places à l'écran. */
export function voisinEcran(l: HTMLElement[], de: HTMLElement, touche: string): HTMLElement | null {
  const a = de.getBoundingClientRect(), ax = a.left + a.width / 2, ay = a.top + a.height / 2, vert = touche === 'ArrowUp' || touche === 'ArrowDown', sens = touche === 'ArrowRight' || touche === 'ArrowDown' ? 1 : -1;
  let but: HTMLElement | null = null, d = Infinity;
  for (const x of l) {
    if (x === de) continue;
    const r = x.getBoundingClientRect(); if (!r.width) continue;
    const dx = r.left + r.width / 2 - ax, dy = r.top + r.height / 2 - ay, avance = (vert ? dy : dx) * sens, ecart = Math.abs(vert ? dx : dy);
    // À gauche et à droite, on reste sur la ligne.
    if (avance < 4 || (!vert && ecart > a.height / 2)) continue;
    const n = avance + ecart * (vert ? 2 : 3);
    if (n < d) { d = n; but = x; }
  }
  return but;
}
