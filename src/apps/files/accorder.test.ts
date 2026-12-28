// @vitest-environment jsdom
import { expect, test } from 'vitest';
import { accorder, type Piece } from './accorder';

const pieces = (s: string): Piece[] => s.split(' ').filter(Boolean).map(x => { const [cle, marque = ''] = x.split(':'); return { cle, marque, html: () => `<b>${x}</b>` }; });
const monter = (s: string) => {
  const r = document.createElement('div'), pose = accorder(r);
  pose(pieces(s));
  return { r, pose: (x: string) => pose(pieces(x)), lire: () => [...r.children].map(e => e.textContent).join(' ') };
};

test('rien ne change : aucun élément créé ni touché', () => {
  const m = monter('a b c'), mo = new MutationObserver(() => {});
  mo.observe(m.r, { childList: true, subtree: true });
  expect(m.pose('a b c')).toEqual([]);
  expect(mo.takeRecords()).toEqual([]);
});

test('ajout, retrait et modification ne recréent que les éléments concernés', () => {
  const m = monter('a b c d'), [a, , c] = m.r.children;
  expect(m.pose('a b2 c d:1 e').map(e => e.textContent)).toEqual(['b2', 'd:1', 'e']);
  expect(m.lire()).toBe('a b2 c d:1 e');
  expect(m.r.children[0]).toBe(a);
  expect(m.r.children[2]).toBe(c);
});

test('un élément qui change de place ne déplace pas les autres', () => {
  for (const suite of ['b c d e a', 'e a b c d', 'a c d b e']) {
    const m = monter('a b c d e'), mo = new MutationObserver(() => {});
    mo.observe(m.r, { childList: true });
    expect(m.pose(suite)).toEqual([]);
    expect(m.lire()).toBe(suite);
    expect(mo.takeRecords().length).toBeLessThanOrEqual(2);
  }
});

test('ordre toujours juste, quels que soient les changements', () => {
  const m = monter('');
  let g = 7;
  const alea = (n: number) => { g = (g * 48271) % 2147483647; return g % n; };
  for (let i = 0; i < 300; i++) {
    const l = [...'abcdefghij'].filter(() => alea(3)).map(x => ({ x: `${x}:${alea(3)}`, o: alea(100) })).sort((a, b) => a.o - b.o).map(y => y.x).join(' ');
    m.pose(l);
    expect(m.lire()).toBe(l);
  }
});
