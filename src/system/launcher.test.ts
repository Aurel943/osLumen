// @vitest-environment jsdom
import { beforeEach, describe, expect, it, vi } from 'vitest';
import { trouverAppli, type Installed } from './launcher';

const app = (cle: string, o: Partial<Installed> = {}): Installed => ({ cle, name: cle, wm: '', prog: '', double: false, ...o });
const L = [
  app('firefox-esr', { prog: 'firefox-esr' }),
  app('org.gnome.Nautilus', { prog: 'nautilus' }),
  app('google-chrome', { wm: 'Google-chrome', prog: 'google-chrome-stable' }),
  app('chrome-abc-Default', { wm: 'crx_abc', prog: 'google-chrome-stable' }),
  app('org.xfce.mousepad', { prog: '' }),
  app('wine-Programs-Outil', { prog: 'outil' }),
  app('un', { prog: 'commun' }), app('deux', { prog: 'commun' }),
];
const cle = (c: string, p?: (c: string) => boolean) => trouverAppli(c, L, p)?.cle ?? null;

describe('appli d’une fenêtre', () => {
  it('reconnaît le nom annoncé, le fichier, le programme ou la fin de l’identifiant', () => {
    expect(cle('Google-chrome')).toBe('google-chrome');
    expect(cle('crx_abc')).toBe('chrome-abc-Default');
    expect(cle('org.gnome.Nautilus')).toBe('org.gnome.Nautilus');
    expect(cle('firefox-esr')).toBe('firefox-esr');
    expect(cle('Mousepad')).toBe('org.xfce.mousepad');
    expect(cle('Outil.exe')).toBe('wine-Programs-Outil');
  });
  it('ne devine pas : inconnue ou ambiguë, aucune ; sauf si une seule est épinglée', () => {
    expect(cle('')).toBeNull();
    expect(cle('autre')).toBeNull();
    expect(cle('commun')).toBeNull();
    expect(cle('commun', c => c === 'deux')).toBe('deux');
  });
  it('entre deux applis du même nom, prend celle du menu', () => {
    const l = [app('a', { wm: 'X' }), app('b', { wm: 'X', double: true })];
    expect(trouverAppli('x', l)?.cle).toBe('a');
  });
});

describe('LibreOffice', () => {
  it('reconnaît ses boîtes de dialogue', () => {
    const l = [app('org.libreoffice.LibreOffice', { wm: 'libreoffice-startcenter' }), app('org.libreoffice.LibreOffice.writer', { wm: 'libreoffice-writer' })];
    expect(trouverAppli('Soffice', l)?.cle).toBe('org.libreoffice.LibreOffice');
    expect(trouverAppli('libreoffice-writer', l)?.cle).toBe('org.libreoffice.LibreOffice.writer');
  });
});

describe('applis de l’ordinateur épinglées', () => {
  beforeEach(() => { localStorage.clear(); vi.resetModules(); });
  /** Appli de bureau simulée : seules les commandes du lanceur répondent. */
  async function lumen(l: Installed[]) {
    const appels: [string, unknown][] = [];
    vi.stubGlobal('matchMedia', () => ({ matches: false, addEventListener() {} }));
    vi.doMock('../core/env', () => ({ inTauri: () => true }));
    vi.doMock('@tauri-apps/api/core', () => ({ invoke: (c: string, a: unknown) => { appels.push([c, a]); return Promise.resolve(c === 'list_apps' ? l : c === 'app_icons' ? { firefox: 'data:image/png;base64,AA' } : null); } }));
    const { setApps } = await import('../wm/wm');
    setApps({ files: { n: 'Fichiers', g: '', c: '#000' }, notes: { n: 'Bloc-notes', g: '', c: '#000' } } as never);
    return { appels, L: await import('./launcher'), E: await import('../shell/epingles'), A: await import('../shell/applis') };
  }
  it('gardent leur place, même absentes un moment', async () => {
    const { L, E, A } = await lumen([app('firefox', { name: 'Firefox' })]);
    E.setPins(['files', 'x:partie', 'x:firefox']);
    expect(E.pins()).toEqual(['files', 'x:partie', 'x:firefox']);
    expect(E.pins().filter(A.existe)).toEqual(['files']);
    await L.installedApps();
    expect(E.pins().filter(A.existe)).toEqual(['files', 'x:firefox']);
    // Deuxième place affichée : devant Firefox, l'appli absente n'est pas comptée.
    E.pin('notes', 1);
    expect(E.pins()).toEqual(['files', 'x:partie', 'notes', 'x:firefox']);
    E.unpin('x:firefox');
    expect(E.isPinned('x:firefox')).toBe(false);
  });
  it('s’épinglent aussi au menu Démarrer, qui suit la liste d’origine tant qu’on n’y touche pas', async () => {
    const { L, E, A } = await lumen([app('firefox', { name: 'Firefox' })]);
    const { store } = await import('../core/store'), H = await import('../core/historique');
    expect(E.menuApps()).toEqual(['files', 'notes']);
    await L.installedApps();
    E.placerMenu('x:firefox', 1);
    expect(E.menuApps()).toEqual(['files', 'x:firefox', 'notes']);
    expect(H.gestes().at(-1)!.texte).toBe('« Firefox » ajouté au menu Démarrer');
    // Désinstallée puis réinstallée, elle retrouve sa place ; la barre n'a pas bougé.
    expect(E.menuApps().filter(A.existe)).toHaveLength(3);
    expect(E.isPinned('x:firefox')).toBe(false);
    // Deux rangements de suite : une seule ligne, qui ramène au premier ordre.
    E.placerMenu('notes', 0); E.placerMenu('files', 0);
    E.placerMenu('x:firefox', 0);
    expect(H.gestes()).toHaveLength(2);
    await H.defaire(H.gestes().at(-1)!.id);
    expect(E.menuApps()).toEqual(['files', 'x:firefox', 'notes']);
    await H.defaire(H.gestes()[0].id);
    expect(store.get('menu', null)).toBeNull();
  });
  it('se lancent par leur nom fixe, une seule fois malgré un double clic, avec leur vraie icône', async () => {
    const { appels, L, A } = await lumen([app('firefox', { name: 'Firefox' })]);
    await L.installedApps();
    expect(A.icoAppli('x:firefox', 26)).toContain('<svg');
    await vi.waitFor(() => expect(A.icoAppli('x:firefox', 26)).toContain('data:image/png'));
    A.ouvrirAppli('x:firefox', true); A.ouvrirAppli('x:firefox', true);
    await vi.waitFor(() => expect(appels.filter(x => x[0] === 'launch_app')).toEqual([['launch_app', { cle: 'firefox' }]]));
    expect(A.demarre('x:firefox')).toBe(true);
  });
});
