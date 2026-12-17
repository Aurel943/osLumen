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
