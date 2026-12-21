// @vitest-environment jsdom
import { beforeEach, describe as group, expect, it, vi } from 'vitest';
import { MAX, clearJournal, describe, initJournal, journal, journalText, logError } from './journal';
import { store } from './store';

group('journal des erreurs', () => {
  beforeEach(() => { clearJournal(); vi.useRealTimers(); });

  it('garde les erreurs, la plus récente en premier', () => {
    logError('A', new Error('un'));
    logError('B', 'deux');
    expect(journal().map(e => e.msg)).toEqual(['deux', 'un']);
    expect(journal()[0].src).toBe('B');
  });

  it('regroupe la même erreur répétée en rafale', () => {
    for (let i = 0; i < 10; i++) logError('Boucle', 'toujours pareil');
    expect(journal()).toHaveLength(1);
  });

  it('ne dépasse pas la taille maximale', () => {
    for (let i = 0; i < MAX + 30; i++) logError('N', 'erreur ' + i);
    expect(journal()).toHaveLength(MAX);
    expect(journal()[0].msg).toBe('erreur ' + (MAX + 29));
  });

  it('est enregistré entre deux lancements', () => {
    vi.useFakeTimers();
    logError('Disque', 'plein');
    vi.advanceTimersByTime(1100);
    expect(store.get<{ msg: string }[]>('journal', [])[0].msg).toBe('plein');
  });

  it('décrit les erreurs de toutes sortes', () => {
    expect(describe(new TypeError('x'))).toBe('x');
    expect(describe('texte de Rust')).toBe('texte de Rust');
    expect(describe({ code: 3 })).toBe('{"code":3}');
  });

  it('capture les erreurs non rattrapées et les promesses rejetées', () => {
    const t = new EventTarget();
    initJournal(t as unknown as Window);
    t.dispatchEvent(Object.assign(new Event('error'), { message: 'boum', error: new Error('boum'), filename: 'http://x/assets/app.js', lineno: 12 }));
    t.dispatchEvent(Object.assign(new Event('unhandledrejection'), { reason: 'refusé' }));
    t.dispatchEvent(new Event('error')); // image introuvable : ignorée
    expect(journal().map(e => `${e.src}: ${e.msg}`)).toEqual(['Promesse: refusé', 'Erreur: boum (app.js:12)']);
    expect(journalText()).toMatch(/\[Erreur\]  boum/);
  });
});
