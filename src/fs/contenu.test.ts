// @vitest-environment jsdom
import { beforeEach, describe, expect, it } from 'vitest';
import { fs, initFS } from './index';
import { passage } from './texte';

describe('passage', () => {
  it('trouve sans accents ni majuscules et montre l’original', () => {
    expect(passage(['a.txt'], 'La facture d’Électricité\nest réglée.', 'electricite')).toMatchObject({ before: 'La facture d’', hit: 'Électricité', after: ' est réglée.' });
    expect(passage(['a.txt'], 'Un bœuf entier', 'boeuf')).toMatchObject({ before: 'Un ', hit: 'bœuf' });
  });
  it('demande tous les mots, dans le texte ou dans le nom', () => {
    expect(passage(['Factures', 'a.txt'], 'gaz de février', 'facture gaz')?.hit).toBe('gaz');
    expect(passage(['a.txt'], 'gaz de février', 'facture gaz')).toBeNull();
    expect(passage(['a.txt'], 'gaz', 'ga')).toBeNull();
  });
  it('coupe un long texte autour du mot, sans couper un mot', () => {
    const r = passage(['a.txt'], 'mot '.repeat(50) + 'trésor' + ' fin'.repeat(80), 'tresor')!;
    expect(r.before).toMatch(/^…mot( mot)* $/); expect(r.after).toMatch(/…$/); expect(r.before.length).toBeLessThan(50);
  });
});

describe('recherche dans les documents', () => {
  beforeEach(async () => { localStorage.clear(); await initFS(); });
  it('lit les textes, mais pas la corbeille', async () => {
    const d = fs().special.documents;
    await fs().writeText([...d, 'idée.md'], 'Planter un cerisier au printemps');
    await fs().writeText([...d, 'vieux.txt'], 'cerisier abattu');
    await fs().remove([...d, 'vieux.txt']);
    expect((await fs().searchText('CERISIER', 5)).map(x => x.path.at(-1))).toEqual(['idée.md']);
  });
});
