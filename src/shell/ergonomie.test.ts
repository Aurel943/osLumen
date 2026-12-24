import { describe, expect, it } from 'vitest';
import { deplacer, placer, voisine, type Case } from './grille';
import { touche } from './lasso';
import { ranger, type MenuItem } from './contextmenu';
import { rang } from './rang';
import { REGLAGES } from './reglages';
import { verbe } from '../wm/dialog';
import { reduire } from '../wm/apercu';

const m = (o: Record<string, Case>) => new Map(Object.entries(o));

describe('grille du bureau', () => {
  it('remplit colonne par colonne et respecte les places gardées', () => {
    expect([...placer(['a', 'b', 'c'], { b: [2, 1] }, 4, 2)]).toEqual([['b', [2, 1]], ['a', [0, 0]], ['c', [0, 1]]]);
  });
  it('replace une icône dont la case n’existe plus ou est déjà prise', () => {
    const p = placer(['a', 'b', 'c'], { a: [9, 9], b: [1, 0], c: [1, 0] }, 3, 3);
    expect(p.get('b')).toEqual([1, 0]);
    expect(p.get('a')).toEqual([0, 0]);
    expect(p.get('c')).toEqual([0, 1]);
  });
  it('déplace un groupe sans le déformer, même contre le bord', () => {
    const p = deplacer(m({ a: [0, 0], b: [0, 1], c: [3, 3] }), ['a', 'b'], 99, 0, 5, 5);
    expect(p.get('a')).toEqual([4, 0]);
    expect(p.get('b')).toEqual([4, 1]);
  });
  it('ne met jamais deux icônes sur la même case', () => {
    const p = deplacer(m({ a: [0, 0], b: [1, 0] }), ['a'], 1, 0, 3, 3);
    expect(p.get('b')).toEqual([1, 0]);
    expect(p.get('a')).not.toEqual([1, 0]);
  });
  it('trouve la voisine dans une direction', () => {
    const p = m({ a: [0, 0], b: [0, 1], c: [1, 0] });
    expect(voisine(p, 'a', 'ArrowDown')).toBe('b');
    expect(voisine(p, 'a', 'ArrowRight')).toBe('c');
    expect(voisine(p, 'a', 'ArrowUp')).toBeNull();
  });
});

it('lasso : deux rectangles se touchent', () => {
  const a = { l: 0, t: 0, r: 10, b: 10 };
  expect(touche(a, { l: 5, t: 5, r: 20, b: 20 })).toBe(true);
  expect(touche(a, { l: 11, t: 0, r: 20, b: 10 })).toBe(false);
});

it('menu : pas de séparateur en trop', () => {
  const f = (): void => {}, x: MenuItem = ['a', f];
  expect(ranger(['-', x, '-', '-', x, '-'])).toEqual([x, '-', x]);
});

it('question : le bouton porte le verbe', () => {
  expect(verbe('Supprimer définitivement « a » ?')).toBe('Supprimer');
  expect(verbe('Éteindre l’ordinateur ? Les fenêtres ouvertes seront fermées.')).toBe('Éteindre');
  expect(verbe('Nouveau nom')).toBe('OK');
});

it('aperçu : réduit sans agrandir ni déformer', () => {
  expect(reduire(800, 400, 200, 200)).toEqual({ k: .25, w: 200, h: 100 });
  expect(reduire(100, 50, 200, 200).k).toBe(1);
});

describe('classement de la recherche', () => {
  it('le nom exact, puis le début, puis un mot, puis les mots-clés', () => {
    expect(rang('calculatrice', 'Calculatrice')).toBe(0);
    expect(rang('calc', 'Calculatrice')).toBe(1);
    expect(rang('ecran', 'Capture d’écran')).toBe(2);
    expect(rang('notes', 'Bloc-notes')).toBe(2);
    expect(rang('trice', 'Calculatrice')).toBe(3);
    expect(rang('virus', 'Sécurité', 'antivirus')).toBe(4);
    expect(rang('zzz', 'Calculatrice', 'calcul')).toBe(Infinity);
  });
  it('« ca » ne sort pas toutes les applis', () => {
    expect(rang('ca', 'Sécurité', 'cascade')).toBe(Infinity);
  });
  it('chaque réglage a sa catégorie', () => {
    for (const [t, c] of REGLAGES) { expect(t).toBeTruthy(); expect(c).toMatch(/^(apparence|espaces|ecran|son|reseau|appareils|energie|region|acces|compte|systeme|admin|maj|donnees)$/); }
  });
});
