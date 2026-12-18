/** Suggestions de la barre d'adresse du Navigateur : ce que fera Entrée, onglets ouverts, favoris, historique, recherches. */
import { adresse, lisible, site, type Moteur } from './moteurs';
import { plier } from '../fs/texte';

export interface Sugg { type: 'aller' | 'chercher' | 'onglet' | 'page'; texte: string; sous?: string; url?: string; id?: number; favori?: boolean }

interface Source {
  moteur: Moteur; idMoteur: string; actif: number;
  onglets: { id: number; titre: string; url: string }[];
  favoris: { url: string; titre: string }[];
  historique: { url: string; titre: string; t: number }[];
  /** Suggestions du moteur de recherche. */
  distantes: string[];
}

/** Pertinence d'une page pour le texte tapé : 0 si elle ne correspond pas. */
export function score(q: string, url: string, titre: string): number {
  const l = plier(lisible(url)), t = plier(titre), s = plier(site(url));
  if (l.startsWith(q) || s.startsWith(q)) return 4;
  if (t.split(/[\s\-–—|:·,.]+/).some(m => m.startsWith(q))) return 3;
  if (s.includes(q)) return 2;
  if (t.includes(q) || l.includes(q)) return 1;
  return 0;
}

export function classer(texte: string, src: Source): Sugg[] {
  const t = texte.trim(), q = plier(t);
  if (!t) return [];
  const out: Sugg[] = [];
  // 1. Ce que fait Entrée : aller à l'adresse, ou chercher le texte.
  const a = adresse(t, src.idMoteur);
  out.push(a.startsWith(src.moteur.q) ? { type: 'chercher', texte: t, sous: `Rechercher avec ${src.moteur.n}`, url: a } : { type: 'aller', texte: lisible(a), sous: 'Aller au site', url: a });
  // 2. Onglets ouverts.
  const vus = new Set<string>([a]);
  for (const o of src.onglets) {
    if (o.id === src.actif || !score(q, o.url, o.titre)) continue;
    out.push({ type: 'onglet', texte: o.titre || lisible(o.url), url: o.url, id: o.id });
    vus.add(o.url);
    if (out.length >= 3) break;
  }
  // 3. Favoris et historique : les plus pertinents, puis les plus fréquents et récents.
  const pages = new Map<string, { url: string; titre: string; s: number; n: number; t: number; favori: boolean }>();
  const fav = new Set(src.favoris.map(f => f.url));
  for (const p of [...src.favoris.map(f => ({ ...f, t: 0 })), ...src.historique]) {
    if (vus.has(p.url)) continue;
    const s = score(q, p.url, p.titre); if (!s) continue;
    const e = pages.get(p.url);
    if (e) { e.n++; e.t = Math.max(e.t, p.t); if (!e.titre && p.titre) e.titre = p.titre; }
    else pages.set(p.url, { url: p.url, titre: p.titre, s: s + (fav.has(p.url) ? 1 : 0), n: 1, t: p.t, favori: fav.has(p.url) });
  }
  const meilleures = [...pages.values()].sort((x, y) => y.s - x.s || y.n - x.n || y.t - x.t).slice(0, 4);
  for (const p of meilleures) out.push({ type: 'page', texte: p.titre || lisible(p.url), sous: lisible(p.url), url: p.url, favori: p.favori });
  // 4. Recherches proposées par le moteur.
  for (const d of src.distantes) {
    if (out.length >= 10) break;
    if (plier(d) === q) continue;
    out.push({ type: 'chercher', texte: d, url: src.moteur.q + encodeURIComponent(d) });
  }
  return out;
}
