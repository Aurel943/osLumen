// @vitest-environment jsdom
import { describe, expect, it, vi } from 'vitest';
vi.hoisted(() => { (globalThis as unknown as { matchMedia: unknown }).matchMedia = () => ({ matches: false, addEventListener() {} }); });
import { entrees, partage, type Entree } from './zone';

const e = (id: number, titre: string, x: Partial<Entree> = {}): Entree => ({ id, titre, actif: true, coche: null, sep: false, enfants: [], ...x });

describe('applis ouvertes sans fenêtre', () => {
  it('ne cache des icônes que s’il y en a au moins deux à cacher', () => {
    expect(partage([1, 2, 3, 4, 5], 4)).toEqual([[1, 2, 3, 4, 5], []]);
    expect(partage([1, 2, 3, 4, 5, 6], 4)).toEqual([[1, 2, 3, 4], [5, 6]]);
  });
  it('reprend le menu de l’appli : coches, grisés, séparateurs, sous-menus', () => {
    const choisir = vi.fn(), ouvrir = vi.fn();
    const l = entrees([e(1, 'Muet', { coche: true }), e(2, '', { sep: true }), e(3, ''), e(4, 'Statut', { enfants: [e(5, 'Absent')] }), e(6, 'Quitter', { actif: false })], choisir, ouvrir);
    expect(l.map(x => (x === '-' ? x : [x[0], x[2]]))).toEqual([['Muet', { off: false, on: true }], '-', ['Statut ›', { off: false }], ['Quitter', { off: true }]]);
    (l[0] as [string, () => void])[1](); (l[2] as [string, () => void])[1]();
    expect(choisir).toHaveBeenCalledWith(expect.objectContaining({ id: 1 }));
    expect(ouvrir).toHaveBeenCalledWith([expect.objectContaining({ id: 5 })]);
  });
});
