// @vitest-environment jsdom
import { describe, expect, it, vi } from 'vitest';
import { localSnapshot, store, useFileBackend } from './store';

describe('stockage des réglages', () => {
  it('reprend le localStorage puis enregistre dans le fichier', async () => {
    vi.useFakeTimers();
    localStorage.setItem('lumen.set', '{"theme":"dark"}');
    localStorage.setItem('autre', 'x');
    expect(localSnapshot()).toEqual({ set: '{"theme":"dark"}' });
    const save = vi.fn(async (_json: string) => {});
    useFileBackend(localSnapshot(), save);
    expect(store.get('set', {})).toEqual({ theme: 'dark' });
    store.set('ttt', { X: 1 });
    store.set('recent', []);
    expect(save).not.toHaveBeenCalled();
    vi.advanceTimersByTime(500);
    expect(save).toHaveBeenCalledTimes(1);
    expect(JSON.parse(save.mock.calls[0][0])).toEqual({ set: '{"theme":"dark"}', ttt: '{"X":1}', recent: '[]' });
    // Le localStorage n'est plus touché.
    expect(localStorage.getItem('lumen.ttt')).toBeNull();
    store.clear();
    vi.advanceTimersByTime(500);
    expect(JSON.parse(save.mock.calls.at(-1)![0])).toEqual({});
    vi.useRealTimers();
  });
});
