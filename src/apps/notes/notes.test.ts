// @vitest-environment jsdom
import { beforeEach, describe, expect, it } from 'vitest';
import { findAll, nextHit, replaceAll } from './find';
import { adoptDraft, dropDraft, keepDraft, newDraftId, orphans, releaseDraft } from './drafts';

describe('rechercher et remplacer', () => {
  it('trouve sans tenir compte des majuscules, sauf demande', () => {
    expect(findAll('Été, été, ÉTÉ', 'été')).toHaveLength(3);
    expect(findAll('Été, été, ÉTÉ', 'été', true)).toEqual([{ a: 5, b: 8 }]);
    expect(findAll('a.b axb', 'a.b')).toEqual([{ a: 0, b: 3 }]);
    expect(findAll('İİ x', 'x')).toEqual([{ a: 3, b: 4 }]);
    expect(findAll('aaa', '')).toEqual([]);
  });
  it('avance, recule et boucle', () => {
    const h = findAll('x-x-x', 'x');
    expect([nextHit(h, 0), nextHit(h, 1), nextHit(h, 5)]).toEqual([0, 1, 0]);
    expect([nextHit(h, 2, true), nextHit(h, 0, true), nextHit([], 0)]).toEqual([0, 2, -1]);
  });
  it('remplace tout, sans interpréter le texte', () => {
    expect(replaceAll('un chat, un chien', findAll('un chat, un chien', 'un'), '$&')).toBe('$& chat, $& chien');
  });
});

describe('brouillons', () => {
  beforeEach(() => localStorage.clear());
  it('se reprennent une seule fois, par fichier', () => {
    const a = newDraftId(), b = newDraftId();
    keepDraft(a, { path: null, text: 'libre', at: 1 }); keepDraft(b, { path: ['Documents', 'x.txt'], text: 'x', at: 2 });
    expect(adoptDraft(null)).toBeNull();
    releaseDraft(a); releaseDraft(b);
    expect(orphans()).toHaveLength(2);
    expect(adoptDraft(['Documents', 'x.txt'])?.[1].text).toBe('x');
    expect(orphans().map(d => d.text)).toEqual(['libre']);
    dropDraft(a); dropDraft(b);
    expect(localStorage.getItem('lumen.brouillons')).toBeNull();
  });
  it('refuse un texte énorme', () => { expect(keepDraft(newDraftId(), { path: null, text: 'x'.repeat(1_000_001), at: 1 })).toBe(false); });
});
