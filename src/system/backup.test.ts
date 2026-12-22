// @vitest-environment jsdom
import { beforeEach, describe, expect, it, vi } from 'vitest';
import { fs, setFS } from '../fs';
import { createBrowserFS } from '../fs/browser';
import { store } from '../core/store';

vi.stubGlobal('matchMedia', () => ({ matches: false, addEventListener() {} }));
const { backupNow, listBackups, restoreFiles, restoreSettings, restoredText } = await import('./backup');

describe('sauvegarde', () => {
  beforeEach(() => { localStorage.clear(); setFS(createBrowserFS()); });
  it('range les dossiers et remet les réglages', async () => {
    await fs().writeText([...fs().special.documents, 'note.txt'], 'bonjour');
    store.set('set', { user: 'Alice' });
    const p = await backupNow();
    expect((await listBackups()).map(b => b.path)).toEqual([p]);
    store.set('set', { user: 'Bob' });
    await restoreSettings(p);
    expect(store.get<{ user: string }>('set', { user: '' }).user).toBe('Alice');
    expect(store.get('fs', null)).not.toBeNull();
    // Les fichiers sont dans l'archive : on l'extrait pour vérifier.
    const { extractZip } = await import('../fs/archive');
    const dir = await extractZip(p);
    expect(await fs().readText([...dir, 'Documents', 'note.txt'])).toBe('bonjour');
  });
  it('remet les fichiers sans rien remplacer', async () => {
    const d = fs().special.documents;
    await fs().writeText([...d, 'a.txt'], 'ancien'); await fs().writeText([...d, 'perdu.txt'], 'p');
    const p = await backupNow();
    await fs().writeText([...d, 'a.txt'], 'nouveau'); await fs().remove([...d, 'perdu.txt']);
    const r = await restoreFiles(p);
    expect([r.added, r.beside, r.failed]).toEqual([1, 1, 0]);
    expect(await fs().readText([...d, 'a.txt'])).toBe('nouveau');
    expect(await fs().readText([...d, 'a (sauvegarde).txt'])).toBe('ancien');
    expect(await fs().readText([...d, 'perdu.txt'])).toBe('p');
    expect(await restoreFiles(p)).toMatchObject({ added: 0, beside: 0, failed: 0 });
    expect(restoredText({ added: 1, same: 2, beside: 0, failed: 0 })).toBe('1 fichier remis à sa place, 2 déjà identiques.');
  });
});
