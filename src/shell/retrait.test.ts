// @vitest-environment jsdom
import { beforeEach, expect, it, vi } from 'vitest';
vi.hoisted(() => { window.matchMedia = (() => ({ matches: false, addEventListener: () => { /* rien */ } })) as never; });
import { DEFAULTS, S } from '../settings/state';
import { question } from './retrait';
import { annonce, emetteurs, notifs, taire } from './toast';
import { ouvrirDemarrage, setDemarrage } from './demarrage';
import { W, initWM, setApps } from '../wm/wm';

beforeEach(() => { document.body.innerHTML = '<div id="desk"><div id="wins"></div></div><div id="toasts"></div>'; Object.assign(S, DEFAULTS); notifs.length = 0; localStorage.clear(); });

it('désinstaller : dit ce qui part, et refuse ce dont Lumen OS a besoin', () => {
  expect(question('VLC', { genre: 'paquet', id: 'vlc', avec: ['vlc-l10n'] })).toEqual({ q: 'Désinstaller « VLC » ? Vos documents ne sont pas touchés. Cet élément partira aussi : vlc-l10n. Le mot de passe d’un administrateur sera demandé.' });
  expect(question('Gimp', { genre: 'boutique', id: 'org.gimp.GIMP', avec: [] })).toEqual({ q: 'Désinstaller « Gimp » ? Vos documents ne sont pas touchés.' });
  expect(question('X', { genre: 'paquet', id: 'x', avec: ['a', 'b', 'c', 'd', 'e', 'f', 'g'] })).toMatchObject({ q: expect.stringContaining('a, b, c, d, e et 2 autres') });
  expect(question('Fenêtres', { genre: 'vital', id: 'openbox', avec: [] })).toHaveProperty('non');
});

it('une appli que l’on fait taire n’affiche plus rien', () => {
  annonce('Discord', 'Message de Zoé', 'Salut');
  expect(document.querySelectorAll('.toast')).toHaveLength(1);
  expect(emetteurs()).toContain('Discord');
  taire('Discord', true);
  annonce('Discord', 'Message de Max', 'Hé');
  expect(document.querySelectorAll('.toast')).toHaveLength(1);
  expect(notifs).toHaveLength(1);
  taire('Discord', false);
  annonce('Discord', 'Message de Max', 'Hé');
  expect(notifs[0]).toMatchObject({ t: 'Message de Max', app: 'Discord' });
  expect(DEFAULTS.muets).toEqual([]);
});

it('les applis choisies s’ouvrent avec la session, une seule fois', async () => {
  initWM(document.querySelector<HTMLElement>('#wins')!);
  setApps({ a: { n: 'A', c: '#000', g: '', w: 300, h: 200, init: () => { /* rien */ } }, b: { n: 'B', c: '#000', g: '', w: 300, h: 200, init: () => { /* rien */ } } } as never);
  setDemarrage('a', true); setDemarrage('b', true); setDemarrage('b', false);
  await ouvrirDemarrage(); await ouvrirDemarrage();
  expect(Object.values(W).map(w => w.app)).toEqual(['a']);
  expect(DEFAULTS.demarrage).toEqual([]);
});
