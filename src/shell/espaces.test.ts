// @vitest-environment jsdom
import { beforeEach, describe, expect, it, vi } from 'vitest';
vi.hoisted(() => { (globalThis as unknown as { matchMedia: unknown }).matchMedia = () => ({ matches: false, addEventListener() {} }); });
import page from '../../index.html?raw';
document.body.innerHTML = page.replace(/^[\s\S]*<body[^>]*>|<script[\s\S]*$/g, '');
import { defaire, gestes, oublier } from '../core/historique';
import { store } from '../core/store';
import { getRecent, addRecent } from '../fs/recent';
import { accentActuel, choisirFondEcran, courant, espaces, fondActuel, nomBureau, nouvelEspace } from '../settings/espaces';
import { S, Q } from '../settings/state';
import { aChanger } from '../system/vpn';
import { W, curDesk, deskCount, initWM, openApp, resetWM, setApps, switchDesk } from '../wm/wm';
import { creer, initEspaces, supprimer } from './espaces';
import { ouvertes } from './demarrage';
import { inverse, pin, pins, unpin } from './epingles';

const app = (n: string) => ({ n, c: '#000', g: '', w: 400, h: 300, init: () => {} });
setApps({ files: app('Fichiers'), notes: app('Notes'), calc: app('Calculatrice'), clock: app('Horloge'), settings: app('Paramètres') });
initWM(document.getElementById('wins')!); initEspaces();
beforeEach(() => { while (deskCount() > 1) resetWM(); store.clear(); oublier(); S.wall = 0; Q.dnd = false; switchDesk(0); });
const travail = () => ({ ...nouvelEspace('Travail', '#3d8bfd'), wall: 3, silence: true, barre: ['notes'] });

describe('espaces', () => {
  it('donne à chaque espace son fond, sa couleur, sa barre, ses récents et son silence', () => {
    addRecent(['a.txt']); openApp('calc');
    creer(travail());
    expect(curDesk()).toBe(1); expect(courant()?.nom).toBe('Travail');
    expect([fondActuel(), accentActuel(), Q.dnd]).toEqual([3, '#3d8bfd', true]);
    expect(pins()).toEqual(['notes']); expect(getRecent()).toEqual([]);
    addRecent(['b.txt']); pin('calc'); choisirFondEcran(2);
    switchDesk(0);
    expect([fondActuel(), Q.dnd, S.wall]).toEqual([0, false, 0]);
    expect(getRecent()).toEqual([['a.txt']]); expect(pins()).not.toEqual(['notes', 'calc']);
    switchDesk(1);
    expect([fondActuel(), pins(), getRecent()]).toEqual([2, ['notes', 'calc'], [['b.txt']]]);
  });
  it('un espace supprimé revient avec ses fenêtres', async () => {
    openApp('calc'); creer(travail()); const w = openApp('notes')!;
    supprimer(1); document.querySelector<HTMLFormElement>('.dlg form')!.requestSubmit();
    expect(deskCount()).toBe(1); expect(espaces()).toEqual([]); expect(W[w.id].desk).toBe(0);
    await defaire(gestes().at(-1)!.id);
    expect(deskCount()).toBe(2); expect(nomBureau(1)).toBe('Travail'); expect(W[w.id].desk).toBe(1);
  });
  it('un nouvel espace réutilise un bureau vide, jamais le premier', () => {
    creer(travail()); expect(deskCount()).toBe(2);
    store.set('espaces', { l: [], ici: 1 });
    creer(nouvelEspace('Perso', '#2a9d8f')); expect(deskCount()).toBe(2); expect(nomBureau(1)).toBe('Perso');
  });
});
describe('annulation de la barre', () => {
  it('ne défait que ce geste', async () => {
    pin('clock'); expect(gestes().at(-1)!.texte).toBe('« Horloge » ajouté à la barre des tâches');
    unpin('files'); expect(gestes().at(-1)!.texte).toBe('« Fichiers » retiré de la barre des tâches');
    await defaire(gestes().at(-1)!.id); expect(pins()[0]).toBe('files');
    expect(inverse(['a', 'c', 'd'], ['a', 'b', 'c'], ['a', 'c'])).toEqual(['a', 'b', 'c', 'd']);
    expect(inverse(['b', 'a', 'd'], ['a', 'b'], ['b', 'a'])).toEqual(['a', 'b', 'd']);
  });
});
it('VPN : ne touche qu’à ceux confiés à un espace', () => {
  const l = [{ id: 'p', name: '', kind: '', active: true }, { id: 't', name: '', kind: '', active: false }, { id: 'x', name: '', kind: '', active: true }];
  expect(aChanger(l, 't', ['p', 't'])).toEqual({ couper: ['p'], mettre: 't' });
  expect(aChanger(l, '', ['p', 't'])).toEqual({ couper: ['p'], mettre: '' });
  expect(aChanger(l, 'absent', ['absent'])).toEqual({ couper: [], mettre: '' });
});
it('applis de l’ordinateur gardées pour la session suivante : une fois chacune, avec leur bureau', () => {
  expect(ouvertes([{ app: 'x:a', desk: 1 }, { app: null, desk: 0 }, { app: 'x:a', desk: 0 }, { app: 'x:b', desk: -1 }])).toEqual([{ app: 'x:a', desk: 1 }, { app: 'x:b', desk: 0 }]);
});
