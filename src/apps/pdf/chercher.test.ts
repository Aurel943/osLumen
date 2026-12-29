import { describe, expect, it } from 'vitest';
import { assembler, morceaux, motif, plierPage, trouver, type Bout } from './chercher';

const cherche = (bouts: Bout[], q: string): string[] => {
  const x = assembler(bouts), re = motif(q);
  return re ? trouver(1, x.t, plierPage(x.t), re).map(h => x.t.slice(h.a, h.b)) : [];
};

describe('recherche dans un PDF', () => {
  it('ignore accents, majuscules et forme des apostrophes', () => {
    expect(cherche([{ str: 'L’Été, l’été et L\'ETE' }], "l'ete")).toEqual(['L’Été', 'l’été', "L'ETE"]);
    expect(cherche([{ str: 'Un cœur, un œuf' }], 'coeur')).toEqual(['cœur']);
    expect(cherche([{ str: 'un œuf' }], 'o')).toEqual(['œ']);
  });
  it('garde les bonnes places après un caractère qui change de longueur', () => {
    expect(cherche([{ str: 'e\u0301te\u0301 😀 cœur puis mot 😀' }], 'mot')).toEqual(['mot']);
    expect(cherche([{ str: 'cœur 😀' }], '😀')).toEqual(['😀']);
  });
  it('trouve un mot coupé en fin de ligne, et un vrai mot composé', () => {
    expect(cherche([{ str: 'infor-', hasEOL: true }, { str: 'mation' }], 'information')).toEqual(['infor-\nmation']);
    expect(cherche([{ str: 'infor\u00ad', hasEOL: true }, { str: 'mation' }], 'information')).toEqual(['infor\u00ad\nmation']);
    expect(cherche([{ str: 'porte-', hasEOL: true }, { str: 'monnaie, porte-monnaie' }], 'porte-monnaie')).toHaveLength(2);
  });
  it('trouve des mots séparés par une fin de ligne ou plusieurs espaces', () => {
    expect(cherche([{ str: 'deux', hasEOL: true }, { str: 'mots, deux \u00a0 mots' }], 'deux mots')).toHaveLength(2);
  });
  it('prend les signes tels quels et ne trouve rien pour une recherche vide', () => {
    expect(cherche([{ str: 'a.b (c) [d] $5 / a+b' }], '(c) [d] $5 / a+b')).toHaveLength(1);
    expect(cherche([{ str: 'axb' }], 'a.b')).toEqual([]);
    expect(motif('  ')).toBeNull();
  });
  it('répartit une occurrence entre les bouts de la page', () => {
    const b = [{ str: 'bon' }, { str: '' }, { str: 'jour', hasEOL: true }, { str: 'toi' }], x = assembler(b), l = b.map(y => y.str.length);
    expect(morceaux(x, l, 1, 5)).toEqual([[0, 1, 3], [2, 0, 2]]);
    expect(morceaux(x, l, 3, 11)).toEqual([[2, 0, 4], [3, 0, 3]]);
  });
});
