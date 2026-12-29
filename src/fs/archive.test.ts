// @vitest-environment jsdom
import { describe, expect, it } from 'vitest';
import { safeParts } from './archive';

describe('chemins dans une archive', () => {
  it('garde les chemins normaux', () => {
    expect(safeParts('Photos/été/plage.jpg')).toEqual(['Photos', 'été', 'plage.jpg']);
    expect(safeParts('dossier/')).toEqual(['dossier']);
    expect(safeParts('a\\b.txt')).toEqual(['a', 'b.txt']);
  });
  it('refuse les chemins dangereux', () => {
    expect(safeParts('../../.bashrc')).toBeNull();
    expect(safeParts('a/../b')).toBeNull();
    expect(safeParts('.ssh/authorized_keys')).toBeNull();
    expect(safeParts('C:evil.txt')).toBeNull();
    expect(safeParts('')).toBeNull();
  });
});

// Aller-retour complet avec le système de fichiers du navigateur.
import { beforeEach } from 'vitest';
import { setFS } from '.';
import { createBrowserFS } from './browser';
import { compressZip, extractZip } from './archive';

describe('compresser puis extraire', () => {
  beforeEach(() => { localStorage.clear(); setFS(createBrowserFS()); });
  it('retrouve les mêmes fichiers', async () => {
    const { fs } = await import('.');
    await fs().writeImage(['Documents', 'Projets', 'logo.png'], 'data:image/png;base64,iVBORw0KGgo=');
    await fs().writeBytes(['Documents', 'Projets', 'son.ogg'], new Uint8Array([1, 2, 3, 250]));
    const name = await compressZip(['Documents', 'Projets']);
    expect(name).toBe('Projets.zip');
    const dest = await extractZip(['Documents', name]);
    expect(dest).toEqual(['Documents', 'Projets (2)']);
    const inside = ['Documents', 'Projets (2)', 'Projets'];
    expect((await fs().list(inside)).map(e => e.name).sort()).toEqual(['Idées.txt', 'logo.png', 'son.ogg']);
    expect(await fs().readText([...inside, 'Idées.txt'])).toContain('carnet de recettes');
    expect([...await fs().readBytes([...inside, 'son.ogg'])]).toEqual([1, 2, 3, 250]);
    expect((await fs().stat([...inside, 'logo.png']))?.image).toBe(true);
  });
  it('extrait les noms refusés ici sous un nom voisin, et compte les cachés', async () => {
    const { fs } = await import('.'), { zipSync } = await import('fflate'), o = (s: string) => new TextEncoder().encode(s);
    await fs().writeBytes(['Documents', 'a.zip'], zipSync({ 'à 12:30.txt': o('un'), 'à 12?30.txt': o('deux'), 'etc./x.txt': o('trois'), '.cache/y': o('z') }));
    let n = 0;
    const d = await extractZip(['Documents', 'a.zip'], x => { n = x; });
    expect((await fs().list(d)).map(e => e.name).sort()).toEqual(['etc_', 'à 12_30 (2).txt', 'à 12_30.txt']);
    expect(await fs().readText([...d, 'à 12_30 (2).txt'])).toBe('deux');
    expect(n).toBe(1);
  });
  it('ne laisse rien d’une extraction interrompue', async () => {
    const { fs } = await import('.'), { zipSync } = await import('fflate'), u = new Uint8Array(3);
    await fs().writeBytes(['Documents', 'b.zip'], zipSync({ 'a.bin': u, 'b.bin': u }));
    const f = fs(), vrai = f.writeBytes.bind(f); let k = 0;
    f.writeBytes = async (p, b) => { if (++k === 2) throw new Error('plus de place'); return vrai(p, b); };
    await expect(extractZip(['Documents', 'b.zip'])).rejects.toThrow('plus de place');
    expect((await f.list(['Documents'])).some(e => e.name === 'b')).toBe(false);
    expect((await f.bin.list()).some(e => e.name === 'b')).toBe(false);
  });
});
