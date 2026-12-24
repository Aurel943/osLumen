/**
 * Résultat d'un calcul tapé (« 12,5 * (3 + 4) », « 20 % de 80 »), ou null si le texte n'en est pas un.
 * Priorités usuelles, sans évaluer de code.
 */
export function calculer(texte: string): number | null {
  const s = texte.replace(/=\s*$/, '').replace(/%\s*de\s+/gi, '%*').replace(/\s/g, '').replace(/,/g, '.').replace(/[×x]/gi, '*').replace(/[÷:]/g, '/').replace(/[−–]/g, '-');
  if (!/^[\d.+\-*/^()%]+$/.test(s) || !/\d/.test(s)) return null;
  // Un nombre seul, même négatif, n'est pas un calcul.
  if (!/[\d.)%][+\-*/^]|%/.test(s)) return null;
  let i = 0;
  const somme = (): number => { let v = produit(); while (s[i] === '+' || s[i] === '-') { const o = s[i++], d = i, b = produit(); const pc = /^[\d.]+%$/.test(s.slice(d, i)); const x = pc ? v * b : b; v = o === '+' ? v + x : v - x; } return v; };
  const produit = (): number => { let v = signe(); while (s[i] === '*' || s[i] === '/') { const o = s[i++], b = signe(); v = o === '*' ? v * b : v / b; } return v; };
  const signe = (): number => (s[i] === '-' ? (i++, -signe()) : s[i] === '+' ? (i++, signe()) : puissance());
  const puissance = (): number => { const b = atome(); return s[i] === '^' ? (i++, b ** signe()) : b; };
  const atome = (): number => {
    let v: number;
    if (s[i] === '(') { i++; v = somme(); if (s[i++] !== ')') return NaN; }
    else { const m = /^(\d+\.?\d*|\.\d+)/.exec(s.slice(i)); if (!m) return NaN; i += m[0].length; v = +m[0]; }
    while (s[i] === '%') { i++; v /= 100; }
    return v;
  };
  const v = somme();
  return i === s.length && Number.isFinite(v) ? +v.toPrecision(12) : null;
}
