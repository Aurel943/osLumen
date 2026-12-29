// @vitest-environment jsdom
import { describe, it, expect, beforeEach } from 'vitest';
import { on } from '../core/bus';
import { createBrowserFS } from './browser';
import { DEF } from './tree';
import { FsError, type FileSystem } from './types';

let f: FileSystem, changes = 0;
on('fs:changed', () => changes++);
beforeEach(() => { localStorage.clear(); f = createBrowserFS(); changes = 0; });

describe('système de fichiers du navigateur', () => {
  it('part des fichiers d’exemple et expose les dossiers usuels', async () => {
    expect((await f.list([])).map(e => e.name)).toEqual(['Bureau', 'Documents', 'Images', 'Musique', 'Téléchargements']);
    expect(f.special).toEqual({ desktop: ['Bureau'], documents: ['Documents'], pictures: ['Images'] });
    expect((await f.places()).map(p => p.label)).toContain('Documents');
  });
  it('relit le format d’origine du localStorage', async () => {
    const old = DEF(); (old.c.Documents as { c: Record<string, unknown> }).c['Ancien.txt'] = { t: 'txt', c: 'bonjour' };
    localStorage.setItem('lumen.fs', JSON.stringify(old));
    const g = createBrowserFS();
    expect(await g.readText(['Documents', 'Ancien.txt'])).toBe('bonjour');
  });
  it('stat distingue dossiers, textes et images', async () => {
    await f.writeImage(['Images', 'a.png'], 'data:image/png;base64,AAAA');
    expect(await f.stat(['Documents'])).toEqual({ name: 'Documents', dir: true, image: false });
    expect(await f.stat(['Documents', 'Bienvenue.txt'])).toMatchObject({ dir: false, image: false });
    expect(await f.stat(['Images', 'a.png'])).toMatchObject({ dir: false, image: true });
    expect(await f.stat(['Absent'])).toBeNull();
    expect(await f.stat(['__proto__'])).toBeNull();
  });
  it('écrit, relit et persiste un texte, puis prévient', async () => {
    await f.writeText(['Documents', 'n.txt'], 'abc');
    expect(changes).toBe(1);
    expect(await createBrowserFS().readText(['Documents', 'n.txt'])).toBe('abc');
  });
  it('list refuse un fichier ou un dossier absent', async () => {
    await expect(f.list(['Documents', 'Bienvenue.txt'])).rejects.toMatchObject({ code: 'not-dir' });
    await expect(f.list(['Nulle', 'part'])).rejects.toBeInstanceOf(FsError);
  });
  it('mkdir et rename refusent un nom déjà pris', async () => {
    await f.mkdir(['Documents', 'X']);
    await expect(f.mkdir(['Documents', 'X'])).rejects.toMatchObject({ code: 'exists' });
    await expect(f.rename(['Documents', 'X'], 'Projets')).rejects.toMatchObject({ code: 'exists' });
    await f.rename(['Documents', 'X'], 'Y');
    expect(await f.stat(['Documents', 'Y'])).not.toBeNull();
    expect(await f.stat(['Documents', 'X'])).toBeNull();
  });
  it('move déplace dans un autre dossier, sans écraser ni entrer en lui-même', async () => {
    await f.mkdir(['Documents', 'A']);
    await f.move(['Documents', 'Bienvenue.txt'], ['Documents', 'A']);
    expect(await f.stat(['Documents', 'A', 'Bienvenue.txt'])).not.toBeNull();
    expect(await f.stat(['Documents', 'Bienvenue.txt'])).toBeNull();
    await f.writeText(['Bienvenue.txt'], 'x');
    await expect(f.move(['Bienvenue.txt'], ['Documents', 'A'])).rejects.toMatchObject({ code: 'exists' });
    await expect(f.move(['Documents'], ['Documents', 'A'])).rejects.toMatchObject({ code: 'denied' });
    await expect(f.move(['Documents', 'A'], ['Nulle'])).rejects.toMatchObject({ code: 'not-found' });
  });
  it('copy duplique fichiers et dossiers, avec « - Copie » si le nom est pris', async () => {
    expect(await f.copy(['Documents', 'Bienvenue.txt'], ['Documents'])).toBe('Bienvenue - Copie.txt');
    expect(await f.copy(['Documents', 'Bienvenue.txt'], ['Documents'])).toBe('Bienvenue - Copie (2).txt');
    expect(await f.readText(['Documents', 'Bienvenue - Copie.txt'])).toBe(await f.readText(['Documents', 'Bienvenue.txt']));
    expect(await f.copy(['Documents'], ['Bureau'])).toBe('Documents');
    expect(await f.stat(['Bureau', 'Documents', 'Bienvenue.txt'])).not.toBeNull();
    await f.writeText(['Bureau', 'Documents', 'Bienvenue.txt'], 'modifié');
    expect(await f.readText(['Documents', 'Bienvenue.txt'])).not.toBe('modifié');
    await expect(f.copy(['Documents'], ['Documents', 'Nouveau'])).rejects.toBeInstanceOf(FsError);
  });
  it('supprimer envoie à la corbeille, sans écraser, puis supprime définitivement depuis la corbeille', async () => {
    expect(await f.remove(['Documents', 'Bienvenue.txt'])).toBe('trash');
    await f.writeText(['Documents', 'Bienvenue.txt'], 'bis');
    expect(await f.remove(['Documents', 'Bienvenue.txt'])).toBe('trash');
    expect((await f.list(['Corbeille'])).map(e => e.name).sort()).toEqual(['Bienvenue (2).txt', 'Bienvenue.txt']);
    expect(await f.stat(['Documents', 'Bienvenue.txt'])).toBeNull();
    expect(await f.remove(['Corbeille', 'Bienvenue.txt'])).toBe('deleted');
    expect((await f.list(['Corbeille'])).map(e => e.name)).toEqual(['Bienvenue (2).txt']);
  });
  it('un dossier part à la corbeille avec son contenu', async () => {
    await f.remove(['Documents', 'Projets']);
    expect(await f.readText(['Corbeille', 'Projets', 'Idées.txt'])).toContain('recettes');
  });
  it('cherche par nom, sans casse', async () => {
    expect(await f.search('IDÉES', 10)).toEqual([['Documents', 'Projets', 'Idées.txt']]);
    expect(await f.search('.txt', 2)).toHaveLength(2);
  });
  it('signale un stockage plein mais garde le fichier pour la session', async () => {
    const set = Storage.prototype.setItem;
    Storage.prototype.setItem = () => { throw new Error('quota'); };
    try {
      await expect(f.writeImage(['Images', 'gros.png'], 'data:image/png;base64,AAAA')).rejects.toMatchObject({ code: 'full' });
    } finally { Storage.prototype.setItem = set; }
    expect(await f.stat(['Images', 'gros.png'])).not.toBeNull();
  });
  it('reset revient au contenu de départ', async () => {
    await f.remove(['Documents']);
    await f.reset!();
    expect((await f.list([])).map(e => e.name)).toEqual(['Bureau', 'Documents', 'Images', 'Musique', 'Téléchargements']);
  });
});

describe('corbeille du navigateur', () => {
  it('garde l’origine, restaure à sa place et recrée le dossier', async () => {
    await f.remove(['Documents', 'Projets', 'Idées.txt']);
    await f.remove(['Documents', 'Projets']);
    const items = await f.bin.list();
    expect(items.map(i => [i.name, i.origin])).toEqual([['Idées.txt', ['Documents', 'Projets']], ['Projets', ['Documents']]]);
    expect(items[0].size).toBeGreaterThan(0);
    expect(items[1].dir).toBe(true);
    await f.bin.restore([items[0].id]);
    expect((await f.list(['Documents', 'Projets'])).map(e => e.name)).toEqual(['Idées.txt']);
    expect((await f.bin.list()).map(i => i.name)).toEqual(['Projets']);
  });
  it('renomme à la restauration si le nom est repris', async () => {
    await f.remove(['Documents', 'Bienvenue.txt']);
    await f.writeText(['Documents', 'Bienvenue.txt'], 'nouveau');
    const [i] = await f.bin.list();
    await f.bin.restore([i.id]);
    expect((await f.list(['Documents'])).map(e => e.name)).toContain('Bienvenue (2).txt');
  });
  it('l’origine survit au rechargement ; purge et vidage suppriment', async () => {
    await f.remove(['Bureau', 'Mémo.txt']);
    await f.remove(['Documents', 'Bienvenue.txt']);
    const g = createBrowserFS(), items = await g.bin.list();
    expect(items.find(i => i.name === 'Mémo.txt')?.origin).toEqual(['Bureau']);
    await g.bin.purge([items[0].id]);
    expect(await g.bin.list()).toHaveLength(1);
    await g.bin.empty();
    expect(await g.bin.list()).toEqual([]);
    expect(await g.bin.canList()).toBe(true);
  });
  it('un fichier ne prend jamais la place d’un dossier', async () => {
    await expect(f.writeText(['Documents', 'Projets'], 'x')).rejects.toMatchObject({ code: 'exists' });
    await expect(f.writeBytes(['Documents', 'Projets'], new Uint8Array([1]))).rejects.toMatchObject({ code: 'exists' });
    expect((await f.list(['Documents', 'Projets'])).length).toBeGreaterThan(0);
  });
});
