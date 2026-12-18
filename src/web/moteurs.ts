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
export const lisible = (u: string): string => u.replace(/^https?:\/\//i, '').replace(/^www\./i, '').replace(/^([^/?#]+)\/$/, '$1');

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
