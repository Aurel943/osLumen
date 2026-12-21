// @vitest-environment jsdom
import { describe, expect, it, vi } from 'vitest';
import type { SysInfo } from '../../system/info';

const invoke = vi.fn(async () => undefined);
vi.mock('@tauri-apps/api/core', () => ({ invoke }));
const toast = vi.fn();
vi.mock('../../shell/toast', () => ({ toast }));
const info = {
  source: 'système', os: 'Linux', host: 'pc', cpuName: 'x', cores: 4, cpu: 10, memTotal: 100, memUsed: 50, diskTotal: 10, diskFree: 5,
  netRx: 0, netTx: 0, uptime: 60, battery: null, online: true, link: null,
  procs: [{ pid: 42, name: 'éditeur', cpu: 3, mem: 1000, killable: true }, { pid: 1, name: 'init', cpu: 0, mem: 10, killable: false }]
} as unknown as SysInfo;
vi.mock('../../system/live', () => ({ lastInfo: () => info }));
const { initMonitor } = await import('./index');

describe('Moniteur système : fin de processus', () => {
  it('ne propose l’arrêt que pour les processus autorisés, après confirmation', async () => {
    const el = document.createElement('div'), body = document.createElement('div');
    el.append(body); document.body.append(el);
    initMonitor({ id: 'w1', app: 'monitor', el, body, max: false, title() { /* */ } });
    const btns = body.querySelectorAll<HTMLButtonElement>('[data-kill]');
    expect([...btns].map(b => b.dataset.kill)).toEqual(['42']);
    btns[0].click();
    expect(invoke).not.toHaveBeenCalled();
    const dlg = el.querySelector('.dlg')!;
    expect(dlg.textContent).toContain('Arrêter « éditeur »');
    dlg.querySelector('form')!.dispatchEvent(new Event('submit', { cancelable: true }));
    await vi.waitFor(() => expect(invoke).toHaveBeenCalledWith('kill_process', { pid: 42, name: 'éditeur' }));
    await vi.waitFor(() => expect(toast).toHaveBeenCalledWith('Processus arrêté', 'éditeur'));
  });
});
