import { describe, expect, it } from 'vitest';
import { commonPrefix, complete } from './complete';
import type { Entry, Path } from '../../fs';

const e = (name: string, dir = false): Entry => ({ name, dir, image: false });
const tree: Record<string, Entry[]> = {
  '': [e('Documents', true), e('Bureau', true), e('Bienvenue.txt')],
  Documents: [e('Notes.txt'), e('Nouveau dossier', true)]
};
const list = async (p: Path) => tree[p.join('/')] ?? [];

describe('complétion du terminal', () => {
  it('complète une commande unique', async () => {
    expect((await complete('his', ['historique', 'ls'], [], list)).value).toBe('historique ');
  });
  it('propose les commandes ambiguës', async () => {
    const r = await complete('c', ['cd', 'cat', 'cp', 'clear'], [], list);
    expect(r.value).toBe('c');
    expect(r.options).toEqual(['cat', 'cd', 'clear', 'cp']);
  });
  it('complète un dossier avec une barre finale', async () => {
    expect((await complete('cd Doc', [], [], list)).value).toBe('cd Documents/');
  });
  it('complète à l’intérieur d’un sous-dossier', async () => {
    expect((await complete('cat Documents/No', [], [], list)).value).toBe('cat Documents/No');
    expect((await complete('cat Documents/Not', [], [], list)).value).toBe('cat Documents/Notes.txt ');
  });
  it('avance jusqu’au préfixe commun', async () => {
    expect((await complete('ls B', [], [], list)).value).toBe('ls B');
    expect((await complete('ls Bu', [], [], list)).value).toBe('ls Bureau/');
  });
  it('préfixe commun sans casse', () => {
    expect(commonPrefix(['Notes', 'nouveau'])).toBe('No');
    expect(commonPrefix([])).toBe('');
  });
});
