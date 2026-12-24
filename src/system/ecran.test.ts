// @vitest-environment jsdom
import { beforeEach, describe, expect, it, vi } from 'vitest';
// jsdom n'a pas matchMedia, lu au chargement des réglages.
vi.hoisted(() => { window.matchMedia = (() => ({ matches: false, addEventListener: () => { /* rien */ } })) as never; });
import { double, tailles, type Display } from './ecran';

const ecran = (o: Partial<Display> = {}): Display => ({ name: 'Virtual-1', primary: true, active: true, current: '1440x900', preferred: '1440x900', modes: ['1440x900', '1920x1080', '1024x768', '640x480'], x: 0, virtuel: true, echelle: false, ...o });

describe('résolutions proposées', () => {
  it('machine virtuelle : la forme de la fenêtre d’abord, dont 2560 × 1600', () => {
    const [forme, autres] = tailles(ecran());
    expect(forme).toEqual(['2880x1800', '2560x1600', '1920x1200', '1680x1050', '1440x900', '1280x800']);
    expect(autres).toContain('1920x1080');
    expect(autres).not.toContain('640x480');
  });
  it('vrai écran : seulement les siennes, et la taille personnalisée affichée', () => {
    const [forme, autres] = tailles(ecran({ name: 'eDP-1', virtuel: false, preferred: '1920x1080', modes: ['1920x1080', '1920x1080i', '1280x720', '1024x768'], current: '2000x1100' }));
    expect([forme, autres]).toEqual([['1920x1080', '1280x720'], ['2000x1100', '1024x768']]);
  });
  it('écran très fin : le double, sauf si tous les pixels sont déjà là', () => {
    expect(double(ecran())).toBe('2880x1800');
    expect(double(ecran({ preferred: '2560x1600' }))).toBe('2560x1600');
  });
});

describe('suivi de l’écran', () => {
  beforeEach(() => { localStorage.clear(); vi.resetModules(); document.body.innerHTML = '<div id="toasts"></div>'; });
  /** Lumen OS simulé : un écran virtuel, dont la taille conseillée dépend du nombre de pixels. */
  async function session(d: Display, set: Record<string, unknown> = {}) {
    const choisis: string[] = [], suivis: Record<string, string>[] = [];
    const poser = (c: string) => { d.current = c === 'auto' ? d.preferred : c === 'fin' ? double(d) : c; };
    vi.doMock('../core/env', () => ({ inTauri: () => true }));
    vi.doMock('@tauri-apps/api/event', () => ({ listen: async () => () => { /* rien */ } }));
    vi.doMock('@tauri-apps/api/core', () => ({ invoke: async (cmd: string, a: { choix: never; nom: string }) => {
      if (cmd === 'ecran_choisir') { choisis.push(a.choix); poser(a.choix); return; }
      if (cmd === 'ecrans_suivre') { suivis.push(a.choix); poser((a.choix as Record<string, string>)[d.name] ?? 'auto'); return { ecrans: [{ ...d }], branches: [] }; }
    } }));
    vi.doMock('./controls', () => ({ isSession: async () => true, zoomConseille: async () => (Math.min(...(d.current ?? '').split('x').map(Number)) >= 1600 ? 200 : 100) }));
    vi.doMock('./nuit', () => ({ syncNight: async () => { /* rien */ } }));
    vi.doMock('../settings/apply', () => ({ apply: () => { /* rien */ } }));
    vi.doMock('../shell/toast', () => ({ toast: () => { /* rien */ } }));
    const { store } = await import('../core/store'); if (Object.keys(set).length) store.set('set', set);
    const { S, loadSettings } = await import('../settings/state'); loadSettings();
    const E = await import('./ecran'); await E.initEcran();
    return { S, E, choisis, suivis, store };
  }

  it('essai gardé : enregistré, et l’affichage grandit avec les pixels', async () => {
    const d = ecran(), { S, E, store } = await session(d);
    expect([S.zoom, S.zoomAuto]).toEqual([100, true]);
    const e = await E.essayer({ ...d }, '2560x1600');
    expect([d.current, S.zoom, S.ecrans]).toEqual(['2560x1600', 200, {}]);
    e.garder();
    expect(store.get<{ ecrans?: object }>('set', {}).ecrans).toEqual({ 'Virtual-1': '2560x1600' });
    await E.suivreEcrans();
    expect(d.current).toBe('2560x1600');
  });
  it('essai annulé : tout revient, rien n’est enregistré', async () => {
    const d = ecran(), { S, E } = await session(d);
    await (await E.essayer({ ...d }, 'fin')).annuler();
    expect([d.current, S.zoom, S.ecrans, E.choixDe('Virtual-1')]).toEqual(['1440x900', 100, {}, 'auto']);
  });
  it('réglages d’avant : une taille choisie à la main n’est pas changée', async () => {
    const { S } = await session(ecran(), { zoom: 150 });
    expect([S.zoom, S.zoomAuto]).toEqual([150, false]);
  });
  it('réglages d’avant : la taille conseillée devient automatique', async () => {
    const { S } = await session(ecran(), { zoom: 100 });
    expect(S.zoomAuto).toBe(true);
  });
});
