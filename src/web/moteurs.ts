/** Moteurs de recherche du Navigateur, et ce que devient le texte tapé dans la barre d'adresse. */
export interface Moteur { n: string; q: string; home: string }

export const MOTEURS: Record<string, Moteur> = {
  google: { n: 'Google', q: 'https://www.google.com/search?q=', home: 'https://www.google.com/' },
  duckduckgo: { n: 'DuckDuckGo', q: 'https://duckduckgo.com/?q=', home: 'https://duckduckgo.com/' },
  qwant: { n: 'Qwant', q: 'https://www.qwant.com/?q=', home: 'https://www.qwant.com/' },
  ecosia: { n: 'Ecosia', q: 'https://www.ecosia.org/search?q=', home: 'https://www.ecosia.org/' },
  bing: { n: 'Bing', q: 'https://www.bing.com/search?q=', home: 'https://www.bing.com/' }
};

export const moteur = (id: string | undefined): Moteur => MOTEURS[id ?? ''] ?? MOTEURS.google;

const HOTE = /^(localhost|\d{1,3}(\.\d{1,3}){3}|[\p{L}\d-]+(\.[\p{L}\d-]+)*\.[\p{L}]{2,})(:\d{1,5})?([/?#]\S*)?$/iu;

/**
 * Adresse à ouvrir pour le texte tapé : une adresse web telle quelle, « exemple.fr » complété en https,
 * et tout le reste (mots, autres schémas comme file: ou javascript:) devient une recherche.
 */
export function adresse(texte: string, id?: string): string {
  const t = texte.trim(), m = moteur(id);
  if (!t) return m.home;
  if (/^https?:\/\/\S+$/i.test(t)) { try { return new URL(t).href; } catch { /* recherche */ } }
  if (HOTE.test(t)) {
    const local = /^(localhost|\d{1,3}(\.\d{1,3}){3})([:/?#]|$)/i.test(t);
    try { return new URL((local ? 'http://' : 'https://') + t).href; } catch { /* recherche */ }
  }
  return m.q + encodeURIComponent(t);
}

/** Adresse lisible : sans « https:// » ni « www. », ni la barre finale d'une page d'accueil. */
/** Décodage Punycode (RFC 3492) d'une étiquette « xn--… » de nom de domaine. */
function punycode(e: string): string | null {
  const B = 36, out: number[] = [];
  let n = 128, i = 0, bias = 72, k0 = e.lastIndexOf('-');
  for (let j = 0; j < Math.max(k0, 0); j++) out.push(e.charCodeAt(j));
  for (let p = k0 + 1; p < e.length;) {
    const ancien = i;
    for (let w = 1, k = B; ; k += B) {
      if (p >= e.length) return null;
      const c = e.charCodeAt(p++), d = c - 48 < 10 ? c - 22 : c - 65 < 26 ? c - 65 : c - 97 < 26 ? c - 97 : B;
      if (d >= B) return null;
      i += d * w;
      const t = k <= bias ? 1 : k >= bias + 26 ? 26 : k - bias;
      if (d < t) break;
      w *= B - t;
    }
    let delta = ancien === 0 ? Math.floor((i - ancien) / 700) : (i - ancien) >> 1, kk = 0;
    delta += Math.floor(delta / (out.length + 1));
    for (; delta > 455; kk += B) delta = Math.floor(delta / 35);
    bias = kk + Math.floor(36 * delta / (delta + 38));
    n += Math.floor(i / (out.length + 1)); i %= out.length + 1;
    if (n > 0x10ffff) return null;
    out.splice(i++, 0, n);
  }
  return String.fromCodePoint(...out);
}

/**
 * Adresse à montrer : « café.fr/été » plutôt que « xn--caf-dma.fr/%C3%A9t%C3%A9 ».
 * Les domaines ne sont montrés en Unicode que s'ils restent en alphabet latin (pas de faux « аpple.com » cyrillique),
 * et seuls les caractères non ASCII sont décodés : %20, %2F ou %3F gardent leur sens.
 */
export function afficherUrl(u: string): string {
  const hote = u.match(/^([a-z][\w+.-]*:\/\/)([^/?#]+)/i);
  if (hote && /xn--/i.test(hote[2])) {
    const h = hote[2].split('.').map(l => {
      if (!/^xn--/i.test(l)) return l;
      const d = punycode(l.slice(4).toLowerCase());
      return d && /^[\p{Script=Latin}\p{N}-]+$/u.test(d) ? d : l;
    }).join('.');
    u = hote[1] + h + u.slice(hote[0].length);
  }
  return u.replace(/(%[0-9a-f]{2})+/gi, run => {
    let t: string;
    try { t = decodeURIComponent(run); } catch { return run; }
    return [...t].map(c => c.charCodeAt(0) < 128 || /[\p{C}\p{Z}]/u.test(c) ? encodeURIComponent(c) : c).join('');
  });
}

export const lisible = (u: string): string => afficherUrl(u).replace(/^https?:\/\//i, '').replace(/^www\./i, '').replace(/^([^/?#]+)\/$/, '$1');

/** Complétion de la barre d'adresse : première adresse connue qui commence par le texte tapé (forme lisible). */
export function completer(saisie: string, adresses: string[]): string | null {
  const s = saisie.toLowerCase();
  if (s.length < 2 || /\s/.test(s)) return null;
  for (const u of adresses) {
    const l = lisible(u);
    if (l.toLowerCase().startsWith(s) && l.length > s.length) {
      // Complète d'abord jusqu'à la fin du nom du site, comme les navigateurs habituels.
      const fin = l.search(/[/?#]/);
      return fin > s.length ? l.slice(0, fin) : l;
    }
  }
  return null;
}

/** Site d'une adresse (sans www.), ou '' si ce n'est pas une page web. */
export function site(u: string): string {
  try { const x = new URL(u); return /^https?:$/.test(x.protocol) ? x.hostname.replace(/^www\./, '') : ''; } catch { return ''; }
}

/** Sites les plus visités : une adresse (la page d'accueil du site) et un titre par site. */
export function frequents(histo: { url: string; titre: string }[], n: number, exclus: string[] = []): { url: string; titre: string }[] {
  const ex = new Set(exclus.map(site));
  const c = new Map<string, { n: number; url: string; titre: string }>();
  for (const v of histo) {
    const s = site(v.url); if (!s || ex.has(s)) continue;
    const e = c.get(s);
    if (e) e.n++; else c.set(s, { n: 1, url: new URL(v.url).origin + '/', titre: s });
  }
  return [...c.values()].sort((a, b) => b.n - a.n).slice(0, n).map(({ url, titre }) => ({ url, titre }));
}

/** Libellé du jour d'une visite : Aujourd'hui, Hier, ou la date. */
export function jour(t: number, maintenant = Date.now()): string {
  const d = new Date(t), m = new Date(maintenant);
  const j = (x: Date) => new Date(x.getFullYear(), x.getMonth(), x.getDate()).getTime();
  const ecart = Math.round((j(m) - j(d)) / 86_400_000);
  if (ecart === 0) return 'Aujourd’hui';
  if (ecart === 1) return 'Hier';
  return d.toLocaleDateString('fr-FR', { weekday: 'long', day: 'numeric', month: 'long', year: d.getFullYear() === m.getFullYear() ? undefined : 'numeric' });
}
