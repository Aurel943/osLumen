/** Hauteurs des rangées d'une longue liste : mesurées pour celles déjà vues, estimées pour les autres. Calculs purs, sans la page. */
export interface Rangees {
  /** Nombre de rangées. */
  readonly n: number;
  /** Place du haut de la rangée `r` ; `haut(n)` est la hauteur totale. */
  haut(r: number): number;
  /** Rangée qui se trouve à cette hauteur (la première ou la dernière au-delà des bords). */
  a(y: number): number;
  /** Retient les hauteurs mesurées à partir de la rangée `de`. */
  noter(de: number, l: number[]): void;
  /** Hauteur supposée des rangées jamais mesurées. */
  estimation: number;
}

export function rangees(n: number, estimation: number): Rangees {
  const h = new Float64Array(n), y = new Float64Array(n + 1);
  /** Les places sont justes jusqu'à cette rangée. */
  let juste = 0;
  const haut = (r: number) => {
    r = Math.max(0, Math.min(n, r));
    for (; juste < r; juste++) y[juste + 1] = y[juste] + (h[juste] || estimation);
    return y[r];
  };
  return {
    n, haut,
    a(v) {
      haut(n);
      let d = 0, f = n - 1;
      while (d < f) { const m = (d + f + 1) >> 1; if (y[m] <= v) d = m; else f = m - 1; }
      return Math.max(0, d);
    },
    noter(de, l) {
      l.forEach((x, i) => { const r = de + i; if (r < n && h[r] !== x) { h[r] = x; juste = Math.min(juste, r); } });
    },
    get estimation() { return estimation; },
    set estimation(e) { if (e !== estimation) { estimation = e; juste = 0; } }
  };
}
