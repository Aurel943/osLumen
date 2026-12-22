// @vitest-environment jsdom
import { beforeEach, describe, expect, it, vi } from 'vitest';

// Session Lumen OS simulée : on avance l'horloge et on regarde ce qui est demandé au système.
const sys = { base: 0, busy: false, calls: [] as string[] };
vi.stubGlobal('matchMedia', () => ({ matches: false, addEventListener() { /* rien */ } }));
vi.mock('../core/env', () => ({ inTauri: () => true }));
vi.mock('@tauri-apps/api/core', () => ({ invoke: async (c: string) => { if (c === 'audio_busy') return sys.busy; sys.calls.push(c); return undefined; } }));
vi.mock('./controls', () => ({ idleMs: async () => Date.now() - sys.base, isLive: async () => false, isSession: async () => true, power: async (a: string) => { sys.calls.push(a); } }));
vi.mock('../shell/session', () => ({ isLocked: () => false, lock: () => sys.calls.push('lock'), lockSecured: () => true }));
vi.mock('../shell/toast', () => ({ toast: vi.fn(), urgent: () => sys.calls.push('alerte') }));
vi.mock('../settings/apply', () => ({ apply: vi.fn() }));
vi.mock('./live', () => ({ lastInfo: () => null }));
const { S } = await import('../settings/state');
const { initEnergy } = await import('./energy');

const min = (n: number) => vi.advanceTimersByTimeAsync(n * 60_000);
describe('veille automatique', () => {
  beforeEach(() => { vi.useFakeTimers(); });
  it('éteint, prévient, endort ; un son d’une autre appli repousse, et le compte repart à sa fin', async () => {
    Object.assign(S, { screenOff: 10, sleepAc: 20 });
    sys.base = Date.now(); sys.busy = true;
    await initEnergy();
    await min(120);
    expect(sys.calls).toEqual([]);
    sys.busy = false;
    await min(5);
    expect(sys.calls).toEqual([]);
    await min(35);
    expect(sys.calls.slice(0, 4)).toEqual(['screen_off', 'alerte', 'lock', 'suspend']);
    // Après le réveil, l'ordinateur ne se rendort pas tout de suite.
    const n = sys.calls.length; sys.calls.length = 0;
    expect(n).toBeGreaterThanOrEqual(4);
    sys.base = Date.now();
    await min(8);
    expect(sys.calls).toEqual([]);
  });
});
