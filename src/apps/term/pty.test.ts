// @vitest-environment jsdom
import { beforeEach, expect, it, vi } from 'vitest';
import type { Win } from '../../wm/wm';

const { invoke, etat } = vi.hoisted(() => ({ invoke: vi.fn(), etat: { frappe: (_: string) => {}, canal: null as null | { onmessage(m: unknown): void } } }));
vi.mock('@xterm/xterm/css/xterm.css', () => ({}));
vi.mock('@xterm/xterm', () => ({ Terminal: class { cols = 80; rows = 24; loadAddon() {} open() {} write() {} reset() {} focus() {} dispose() {} onResize() {} onData(f: (d: string) => void) { etat.frappe = f; } } }));
vi.mock('@xterm/addon-fit', () => ({ FitAddon: class { fit() {} } }));
vi.mock('@tauri-apps/api/core', () => ({ invoke, Channel: class { onmessage = () => {}; constructor() { etat.canal = this; } } }));
import { initPty } from './pty';

const fenetre = (): Win => ({ body: document.createElement('div'), el: document.createElement('div') }) as unknown as Win;
const tues = (): unknown[] => invoke.mock.calls.filter(c => c[0] === 'pty_kill').map(c => c[1].id);
beforeEach(() => { invoke.mockReset(); vi.stubGlobal('ResizeObserver', class { observe() {} disconnect() {} }); });

it('fenêtre fermée pendant le lancement : le shell est arrêté', async () => {
  let lance: (n: number) => void = () => {};
  invoke.mockImplementation(c => c === 'pty_spawn' ? new Promise(ok => { lance = ok; }) : Promise.resolve());
  const w = fenetre(), fini = initPty(w);
  w.ferme = true; w.onclose!(); expect(tues()).toEqual([]);
  lance(7); await fini;
  expect(tues()).toEqual([7]);
});

it('shell terminé puis relancé : l’ancien est libéré, puis le nouveau à la fermeture', async () => {
  let n = 0;
  invoke.mockImplementation(c => Promise.resolve(c === 'pty_spawn' ? ++n : undefined));
  const w = fenetre(); await initPty(w);
  etat.canal!.onmessage({ t: 'exit' }); etat.frappe('\r');
  await vi.waitFor(() => expect(n).toBe(2)); await Promise.resolve();
  expect(tues()).toEqual([1]);
  w.onclose!(); expect(tues()).toEqual([1, 2]);
});
