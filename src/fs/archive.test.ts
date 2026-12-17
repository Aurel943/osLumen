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
});
