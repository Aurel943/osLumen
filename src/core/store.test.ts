// @vitest-environment jsdom
import { describe, expect, it, vi } from 'vitest';
import { enregistrerTout, localSnapshot, store, useFileBackend } from './store';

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
    await vi.advanceTimersByTimeAsync(500);
    expect(JSON.parse(save.mock.calls.at(-1)![0])).toEqual({});
    vi.useRealTimers();
  });

  it('une écriture à la fois, la dernière gagne', async () => {
    const ecrits: string[] = []; let laisser: () => void = () => {};
    useFileBackend({}, json => new Promise<void>(ok => { laisser = () => { ecrits.push(json); ok(); }; }));
    store.set('a', 1); const fin = enregistrerTout();
    store.set('a', 2); laisser(); await vi.waitFor(() => expect(ecrits).toHaveLength(1));
    laisser(); expect(await fin).toBe(true);
    expect(ecrits.at(-1)).toBe('{"a":"2"}');
  });

  it('un réglage changé pendant une écriture ne bloque pas les suivantes', async () => {
    vi.useFakeTimers();
    const save = vi.fn((_: string) => new Promise<void>(ok => setTimeout(ok, 200)));
    useFileBackend({}, save);
    store.set('a', 1); await vi.advanceTimersByTimeAsync(500);
    // Changé pendant l'écriture, donc emporté par la suivante : quand son propre délai arrive, il n'y a plus rien à écrire.
    store.set('a', 2); await vi.advanceTimersByTimeAsync(2000);
    expect(JSON.parse(save.mock.calls.at(-1)![0])).toEqual({ a: '2' });
    store.set('a', 3); await vi.advanceTimersByTimeAsync(2000);
    expect(JSON.parse(save.mock.calls.at(-1)![0])).toEqual({ a: '3' });
    // Rien à écrire à l'extinction, puis un nouveau réglage (extinction annulée).
    expect(await enregistrerTout()).toBe(true);
    store.set('a', 4); await vi.advanceTimersByTimeAsync(2000);
    expect(JSON.parse(save.mock.calls.at(-1)![0])).toEqual({ a: '4' });
    vi.useRealTimers();
  });

  it('la place des fenêtres attend, une valeur identique n’est pas réécrite', async () => {
    vi.useFakeTimers();
    const save = vi.fn(async (_: string) => {});
    useFileBackend({ a: '1' }, save);
    store.set('a', 1); store.remove('absente');
    await vi.advanceTimersByTimeAsync(20_000); expect(save).not.toHaveBeenCalled();
    // Dix minutes à passer d'une fenêtre à l'autre, toutes les secondes : une écriture toutes les 15 s.
    for (let i = 0; i < 600; i++) { store.set('session', [i]); await vi.advanceTimersByTimeAsync(1000); }
    expect(save.mock.calls.length).toBeLessThanOrEqual(40); expect(save.mock.calls.length).toBeGreaterThan(30);
    await vi.advanceTimersByTimeAsync(20_000); save.mockClear();
    // Un vrai réglage part tout de suite, et emporte la place des fenêtres.
    store.set('session', ['x']); store.set('a', 2); store.set('session', ['y']);
    await vi.advanceTimersByTimeAsync(500);
    expect(save).toHaveBeenCalledTimes(1); expect(JSON.parse(save.mock.calls[0][0])).toEqual({ a: '2', session: '["y"]' });
    // Extinction : rien n'attend.
    store.set('session', ['z']); expect(await enregistrerTout()).toBe(true);
    expect(JSON.parse(save.mock.calls.at(-1)![0]).session).toBe('["z"]');
    vi.useRealTimers();
  });

  it('disque plein : signalé une fois, puis réessayé', async () => {
    vi.useFakeTimers();
    let plein = true; const rate = vi.fn(), save = vi.fn(async (_: string) => { if (plein) throw new Error('plein'); });
    useFileBackend({}, save, rate);
    store.set('a', 1); expect(await enregistrerTout()).toBe(false);
    await vi.advanceTimersByTimeAsync(31_000);
    expect(rate).toHaveBeenCalledTimes(1); expect(save).toHaveBeenCalledTimes(2);
    plein = false; await vi.advanceTimersByTimeAsync(31_000);
    expect(JSON.parse(save.mock.calls.at(-1)![0])).toEqual({ a: '1' });
    vi.useRealTimers();
  });

  it('restaurer d’anciens réglages garde les textes pas encore enregistrés', () => {
    useFileBackend({ brouillons: '{"b":{"text":"en cours"}}', clip: '["copié"]' }, async () => {});
    expect(store.dump()).not.toHaveProperty('clip');
    store.restore({ set: '{"theme":"dark"}', brouillons: '{"a":{"text":"ancien"}}' });
    expect(store.get('brouillons', {})).toEqual({ a: { text: 'ancien' }, b: { text: 'en cours' } });
    expect(store.get('clip', [])).toEqual(['copié']);
  });
});
