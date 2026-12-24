/** Différences entre deux textes, ligne par ligne. */
export interface Ligne { /** « = » : dans les deux ; « - » : seulement dans l'ancien ; « + » : seulement dans le nouveau. */ t: '=' | '-' | '+'; l: string }
/** null : textes trop différents et trop longs pour être comparés. */
export function lignes(ancien: string, nouveau: string): Ligne[] | null {
  const a = ancien.split(/\r?\n/), b = nouveau.split(/\r?\n/);
  let d = 0, f = 0;
  while (d < a.length && d < b.length && a[d] === b[d]) d++;
  while (f < a.length - d && f < b.length - d && a[a.length - 1 - f] === b[b.length - 1 - f]) f++;
  const x = a.slice(d, a.length - f), y = b.slice(d, b.length - f), n = x.length, m = y.length;
  if (n * m > 4e6) return null;
  // Plus longue suite commune, de la fin vers le début.
  const T = Array.from({ length: n + 1 }, () => new Uint32Array(m + 1));
  for (let i = n - 1; i >= 0; i--) for (let j = m - 1; j >= 0; j--) T[i][j] = x[i] === y[j] ? T[i + 1][j + 1] + 1 : Math.max(T[i + 1][j], T[i][j + 1]);
  const o: Ligne[] = a.slice(0, d).map(l => ({ t: '=', l }));
  for (let i = 0, j = 0; i < n || j < m;) {
    if (i < n && j < m && x[i] === y[j]) { o.push({ t: '=', l: x[i++] }); j++; }
    else if (i < n && (j === m || T[i + 1][j] >= T[i][j + 1])) o.push({ t: '-', l: x[i++] });
    else o.push({ t: '+', l: y[j++] });
  }
  return [...o, ...a.slice(a.length - f).map((l): Ligne => ({ t: '=', l }))];
}
