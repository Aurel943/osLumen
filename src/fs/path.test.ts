import { describe, it, expect } from 'vitest';
import { resolvePath } from './path';
import { DEF, clean, copyName, dir, getNode, txt, uniq, walk } from './tree';

describe('resolvePath', () => {
  const cwd = ['Documents', 'Projets'];
  it('sans argument, renvoie une copie du dossier courant', () => {
    const r = resolvePath(cwd);
    expect(r).toEqual(cwd);
    expect(r).not.toBe(cwd);
  });
  it('résout un chemin relatif', () => {
    expect(resolvePath(cwd, 'Idées.txt')).toEqual(['Documents', 'Projets', 'Idées.txt']);
  });
  it('résout un chemin absolu', () => {
    expect(resolvePath(cwd, '/Images')).toEqual(['Images']);
    expect(resolvePath(cwd, '/')).toEqual([]);
  });
  it('gère .. et .', () => {
    expect(resolvePath(cwd, '..')).toEqual(['Documents']);
    expect(resolvePath(cwd, '../../Images/./a')).toEqual(['Images', 'a']);
  });
  it('ne remonte pas au-dessus de la racine', () => {
    expect(resolvePath(cwd, '../../../..')).toEqual([]);
  });
  it('ignore les barres obliques répétées ou finales', () => {
    expect(resolvePath([], 'Documents//Projets/')).toEqual(['Documents', 'Projets']);
  });
  it('ne modifie pas le dossier courant', () => {
    resolvePath(cwd, '..');
    expect(cwd).toEqual(['Documents', 'Projets']);
  });
});

describe('arborescence', () => {
  it('getNode trouve fichiers et dossiers, sinon null', () => {
    const root = DEF();
    expect(getNode(root, [])).toBe(root);
    expect(getNode(root, ['Documents', 'Projets', 'Idées.txt'])?.t).toBe('txt');
    expect(getNode(root, ['Documents', 'Absent'])).toBeNull();
    expect(getNode(root, ['Bureau', 'Mémo.txt', 'dedans'])).toBeNull();
  });
  it('uniq propose le premier nom libre', () => {
    const d = dir({ 'Note.txt': txt(''), 'Note (2).txt': txt('') });
    expect(uniq(d, 'Note', '.txt')).toBe('Note (3).txt');
    expect(uniq(d, 'Autre', '.txt')).toBe('Autre.txt');
  });
  it('clean retire les séparateurs et limite la longueur', () => {
    expect(clean('  a/b\\c  ')).toBe('a-b-c');
    expect(clean('x'.repeat(100))).toHaveLength(80);
  });
  it('walk liste tous les chemins en profondeur', () => {
    const paths = walk(DEF(), [], []).map(p => p.join('/'));
    expect(paths).toContain('Documents/Projets/Idées.txt');
    expect(paths).toContain('Images');
    expect(paths).toHaveLength(11);
  });
});

describe('nom de copie', () => {
  it('garde le nom libre, sinon ajoute « - Copie »', () => {
    expect(copyName(['a.txt'], 'b.txt')).toBe('b.txt');
    expect(copyName(['a.txt'], 'a.txt')).toBe('a - Copie.txt');
    expect(copyName(['a.txt', 'a - Copie.txt'], 'a.txt')).toBe('a - Copie (2).txt');
    expect(copyName(['Projets'], 'Projets')).toBe('Projets - Copie');
    expect(copyName(['.bashrc'], '.bashrc')).toBe('.bashrc - Copie');
  });
});
