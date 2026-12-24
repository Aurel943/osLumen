import { beforeEach, describe, expect, it, vi } from 'vitest';
import { defaire, dernier, gestes, noter, oublier, remettre, sansNoter } from './historique';

beforeEach(() => oublier());
describe('historique des gestes', () => {
  it('défait un geste choisi, une seule fois, sans toucher aux autres', async () => {
    const a = vi.fn(), b = vi.fn();
    noter('fenetre', 'A', a); noter('reglage', 'B', b);
    const id = gestes()[0].id;
    expect(await defaire(id)).toBe('A');
    expect(await defaire(id)).toBeNull();
    expect(a).toHaveBeenCalledTimes(1); expect(b).not.toHaveBeenCalled();
    expect(gestes().map(g => g.etat)).toEqual(['annule', 'pret']);
    expect(dernier('fenetre')).toBeUndefined();
  });
  it('regroupe les changements d’un même curseur et revient au tout début', async () => {
    let v = 0; const poser = (n: number, t: number) => { const avant = v; v = n; noter('reglage', `Valeur ${n}`, () => { v = avant; }, 'v', t); };
    poser(5, 1000); poser(8, 2000); poser(9, 3000);
    expect(gestes()).toHaveLength(1); expect(gestes()[0].texte).toBe('Valeur 9');
    await defaire(gestes()[0].id); expect(v).toBe(0);
    poser(3, 4000); poser(4, 100_000); expect(gestes()).toHaveLength(3);
  });
  it('une annulation ne s’annule pas elle-même, et un échec laisse la ligne', async () => {
    noter('bureau', 'X', () => noter('bureau', 'Y', () => {}));
    await defaire(gestes()[0].id); expect(gestes()).toHaveLength(1);
    sansNoter(() => noter('bureau', 'Z', () => {})); expect(gestes()).toHaveLength(1);
    noter('fichier', 'K', async () => { throw new Error('introuvable'); });
    await expect(defaire(gestes()[1].id)).rejects.toThrow('introuvable');
    expect(gestes()[1].etat).toBe('pret');
  });
  it('remet un élément supprimé sans perdre ceux ajoutés depuis', () => {
    const a = { id: 'a', t: 1 }, b = { id: 'b', t: 1 }, c = { id: 'c', t: 1 };
    expect(remettre([b, c], [a, b], [b])).toEqual([b, c, a]);
    expect(remettre([{ id: 'a', t: 2 }, c], [a], [{ id: 'a', t: 2 }])).toEqual([c, a]);
    expect(remettre([a, b, c], [a, c], [a, b, c])).toEqual([a, c]);
  });
});
