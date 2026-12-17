// @vitest-environment jsdom
import { beforeEach, describe, expect, it } from 'vitest';
import { fs, setFS } from '../fs';
import { createBrowserFS } from '../fs/browser';
import { store } from '../core/store';
import { backupNow, listBackups, restoreSettings } from './backup';

describe('sauvegarde', () => {
  beforeEach(() => { localStorage.clear(); setFS(createBrowserFS()); });
  it('range les dossiers et remet les réglages', async () => {
    await fs().writeText([...fs().special.documents, 'note.txt'], 'bonjour');
    store.set('set', { user: 'Alice' });
    const name = await backupNow();
    expect(await listBackups()).toEqual([name]);
    store.set('set', { user: 'Bob' });
    await restoreSettings(name);
    expect(store.get<{ user: string }>('set', { user: '' }).user).toBe('Alice');
    expect(store.get('fs', null)).not.toBeNull();
    // Les fichiers sont dans l'archive : on l'extrait pour vérifier.
    const { extractZip } = await import('../fs/archive');
    const dir = await extractZip(['Sauvegardes', name]);
    expect(await fs().readText([...dir, 'Documents', 'note.txt'])).toBe('bonjour');
  });
});
