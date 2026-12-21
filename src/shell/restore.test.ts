// @vitest-environment jsdom
import { describe, it, expect, beforeEach, vi } from 'vitest';
import { store } from '../core/store';
import { S } from '../settings/state';
import { W, initWM, minimize, openApp, resetWM, setApps, snapTo } from '../wm/wm';
import type { AppDef } from '../wm/types';
import { restoreSession, snapshot, type SavedWin } from './restore';

const app = (n: string, extra: Partial<AppDef> = {}): AppDef => ({ n, c: '#000', g: '', w: 400, h: 300, init: () => {}, ...extra });
document.body.innerHTML = '<div id="wins"></div><div id="snap" hidden></div>';
const host = document.getElementById('wins')!;
Object.defineProperty(host, 'clientWidth', { configurable: true, value: 1000 });
Object.defineProperty(host, 'clientHeight', { configurable: true, value: 600 });
setApps({ notes: app('Notes'), viewer: app('Visionneuse', { hidden: true }) });
initWM(host);

beforeEach(() => { vi.useFakeTimers(); resetWM(); localStorage.clear(); S.restore = true; });

describe('restauration de session', () => {
  it('garde l’ordre, l’ancrage, la réduction et les chemins', () => {
    const a = openApp('notes', ['Documents', 'a.txt'])!;
    const b = openApp('notes')!;
    snapTo(b, 'tr');
    minimize(a);
    const s = snapshot();
    expect(s.map(x => x.arg)).toEqual([['Documents', 'a.txt'], undefined]);
    expect(s[1].snap).toBe('tr');
    expect(s[0].min).toBe(true);
  });
  it('rouvre les fenêtres enregistrées dans l’écran actuel', () => {
    const saved: SavedWin[] = [
      { app: 'notes', arg: ['Documents', 'a.txt'], rect: { x: 1500, y: 20, w: 2000, h: 300 }, max: false, min: false, snap: null, prev: null },
      { app: 'notes', rect: { x: 0, y: 0, w: 500, h: 600 }, max: false, min: false, snap: 'l', prev: { w: '400px', h: '300px' } },
      { app: 'viewer', rect: { x: 0, y: 0, w: 400, h: 300 }, max: false, min: false, snap: null, prev: null },
      { app: 'inconnue', rect: { x: 0, y: 0, w: 400, h: 300 }, max: false, min: false, snap: null, prev: null }
    ];
    store.set('session', saved);
    restoreSession(host);
    const ws = Object.values(W);
    expect(ws).toHaveLength(2);
    expect(ws[0].arg).toEqual(['Documents', 'a.txt']);
    expect([ws[0].el.style.left, ws[0].el.style.width]).toEqual(['0px', '1000px']);
    expect(ws[1].snap).toBe('l');
    expect(ws[1].prev).toEqual({ w: '400px', h: '300px' });
  });
  it('ne rouvre rien si le réglage est coupé', () => {
    store.set('session', [{ app: 'notes', rect: { x: 0, y: 0, w: 400, h: 300 }, max: false, min: false, snap: null, prev: null }]);
    S.restore = false;
    restoreSession(host);
    expect(Object.keys(W)).toHaveLength(0);
  });
});
