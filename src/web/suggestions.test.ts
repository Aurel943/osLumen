import { describe, expect, it } from 'vitest';
import { MOTEURS } from './moteurs';
import { classer, score } from './suggestions';

const base = { moteur: MOTEURS.google, idMoteur: 'google', actif: 1, onglets: [], favoris: [], historique: [], distantes: [] };

describe('suggestions de la barre d’adresse', () => {
  it('commence par ce que fait Entrée', () => {
    expect(classer('chat noir', base)[0]).toMatchObject({ type: 'chercher', texte: 'chat noir', url: 'https://www.google.com/search?q=chat%20noir' });
    expect(classer('lemonde.fr', base)[0]).toMatchObject({ type: 'aller', url: 'https://lemonde.fr/' });
    expect(classer('  ', base)).toEqual([]);
  });

  it('propose les onglets ouverts, les favoris et l’historique, puis les recherches', () => {
    const r = classer('wiki', {
      ...base,
      onglets: [{ id: 1, titre: 'Wikipédia actif', url: 'https://fr.wikipedia.org/' }, { id: 2, titre: 'Wikipédia', url: 'https://fr.wikipedia.org/wiki/Chat' }],
      favoris: [{ url: 'https://wiki.example.org/', titre: 'Mon wiki' }],
      historique: [{ url: 'https://exemple.fr/wiki', titre: 'Page', t: 5 }, { url: 'https://autre.fr/', titre: 'Sans rapport', t: 9 }],
      distantes: ['wiki', 'wikipedia', 'wikihow']
    });
    expect(r.map(x => x.type)).toEqual(['chercher', 'onglet', 'page', 'page', 'chercher', 'chercher']);
    expect(r[1].id).toBe(2);
    expect(r[2]).toMatchObject({ url: 'https://wiki.example.org/', favori: true });
    expect(r.slice(4).map(x => x.texte)).toEqual(['wikipedia', 'wikihow']);
  });

  it('classe les pages par pertinence', () => {
    expect(score('lem', 'https://www.lemonde.fr/', '')).toBe(4);
    expect(score('actu', 'https://x.fr/', 'Le Monde - Actualités')).toBe(3);
    expect(score('onde', 'https://www.lemonde.fr/', '')).toBe(2);
    expect(score('zz', 'https://x.fr/', 'Rien')).toBe(0);
  });
});
