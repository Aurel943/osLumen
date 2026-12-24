// @vitest-environment jsdom
import { describe, it, expect, beforeEach, vi } from 'vitest';
import { on } from '../core/bus';
import type { AppDef } from './types';
import { W, close, focus, getActive, initWM, minimize, openApp, resetWM, restore, setApps, snapKey, snapTo, toggleMax, topWin, unsnap } from './wm';

const init = vi.fn();
const app = (n: string, extra: Partial<AppDef> = {}): AppDef => ({ n, c: '#000', g: '', w: 400, h: 300, init, ...extra });

document.body.innerHTML = '<div id="wins"></div><div id="snap" hidden></div>';
setApps({ a: app('Alpha'), b: app('Bêta'), solo: app('Solo', { single: true }), boom: app('Boom', { init: () => { throw new Error('panne'); } }) });
initWM(document.getElementById('wins')!);

let changes = 0;
on('wm:change', () => changes++);

beforeEach(() => { vi.useFakeTimers(); localStorage.clear(); resetWM(); init.mockClear(); changes = 0; });

describe('gestionnaire de fenêtres', () => {
  it('ouvre une fenêtre avec titre, contenu et focus', () => {
    const w = openApp('a', 42)!;
    expect(w.el.isConnected).toBe(true);
    expect(w.el.querySelector('.tt')!.textContent).toBe('Alpha');
    expect(init).toHaveBeenCalledWith(w, 42);
    expect(getActive()).toBe(w);
    expect(w.el.classList.contains('act')).toBe(true);
    expect(changes).toBeGreaterThan(0);
  });
  it('ignore une appli inconnue', () => {
    expect(openApp('inconnue')).toBeUndefined();
    expect(Object.keys(W)).toHaveLength(0);
  });
  it('affiche l’erreur si l’appli plante à l’ouverture', () => {
    const w = openApp('boom')!;
    expect(w.body.textContent).toBe('Erreur : panne');
  });
  it('met la fenêtre activée au premier plan', () => {
    const w1 = openApp('a')!, w2 = openApp('b')!;
    expect(+w2.el.style.zIndex).toBeGreaterThan(+w1.el.style.zIndex);
    focus(w1);
    expect(getActive()).toBe(w1);
    expect(+w1.el.style.zIndex).toBeGreaterThan(+w2.el.style.zIndex);
    expect(w2.el.classList.contains('act')).toBe(false);
  });
  it('une appli unique ramène sa fenêtre existante', () => {
    const w1 = openApp('solo')!;
    minimize(w1);
    const w2 = openApp('solo');
    expect(w2).toBe(w1);
    expect(w1.el.classList.contains('min')).toBe(false);
    expect(Object.keys(W)).toHaveLength(1);
  });
  it('une appli multiple ouvre une nouvelle fenêtre à chaque fois', () => {
    openApp('a'); openApp('a');
    expect(Object.keys(W)).toHaveLength(2);
  });
  it('réduire donne le focus à la fenêtre visible la plus haute', () => {
    const w1 = openApp('a')!, w2 = openApp('b')!;
    minimize(w2);
    expect(w2.el.classList.contains('min')).toBe(true);
    expect(getActive()).toBe(w1);
    expect(topWin()).toBe(w1);
    minimize(w1);
    expect(getActive()).toBeNull();
    expect(topWin()).toBeNull();
    restore(w2);
    expect(getActive()).toBe(w2);
  });
  it('agrandir bascule et prévient l’appli', () => {
    const w = openApp('a')!;
    w.onresize = vi.fn();
    toggleMax(w);
    expect(w.max).toBe(true);
    expect(w.el.classList.contains('max')).toBe(true);
    toggleMax(w);
    expect(w.max).toBe(false);
    expect(w.onresize).toHaveBeenCalledTimes(2);
  });
  it('fermer retire la fenêtre après l’animation et active la suivante', () => {
    const w1 = openApp('a')!, w2 = openApp('b')!;
    w2.onclose = vi.fn();
    close(w2);
    expect(w2.onclose).toHaveBeenCalled();
    expect(W[w2.id]).toBeUndefined();
    expect(getActive()).toBe(w1);
    expect(w2.el.isConnected).toBe(true);
    vi.advanceTimersByTime(200);
    expect(w2.el.isConnected).toBe(false);
  });
  it('canClose peut empêcher la fermeture', () => {
    const w = openApp('a')!;
    w.canClose = () => false;
    close(w);
    expect(W[w.id]).toBe(w);
  });
  it('les boutons de la barre de titre pilotent la fenêtre', () => {
    const w = openApp('a')!;
    w.el.querySelector<HTMLElement>('.b-max')!.click();
    expect(w.max).toBe(true);
    w.el.querySelector<HTMLElement>('.b-min')!.click();
    expect(w.el.classList.contains('min')).toBe(true);
    w.el.querySelector<HTMLElement>('.b-x')!.click();
    expect(W[w.id]).toBeUndefined();
  });
});

describe('ancrage', () => {
  const host = document.getElementById('wins')!;
  Object.defineProperty(host, 'clientWidth', { configurable: true, value: 1200 });
  Object.defineProperty(host, 'clientHeight', { configurable: true, value: 700 });
  const box = (w: { el: HTMLElement }) => ['left', 'top', 'width', 'height'].map(k => w.el.style.getPropertyValue(k)).join(' ');

  it('ancre en quart puis rend la taille d’avant', () => {
    const w = openApp('a')!, avant = [w.el.style.width, w.el.style.height];
    snapTo(w, 'br');
    expect(box(w)).toBe('600px 350px 600px 350px');
    expect(w.snap).toBe('br');
    unsnap(w);
    expect(w.snap).toBeNull();
    expect([w.el.style.width, w.el.style.height]).toEqual(avant);
  });
  it('enchaîne moitié, quart et restauration au clavier', () => {
    const w = openApp('a')!;
    snapKey('left'); expect(w.snap).toBe('l');
    snapKey('up'); expect(w.snap).toBe('tl');
    expect(box(w)).toBe('0px 0px 600px 350px');
    snapKey('right'); expect(w.snap).toBe('tr');
    snapKey('down'); expect(w.snap).toBe('r');
    snapKey('left'); expect(w.snap).toBeNull();
    snapKey('up'); expect(w.max).toBe(true);
    snapKey('down'); expect(w.max).toBe(false);
    snapKey('down'); expect(w.el.classList.contains('min')).toBe(true);
  });
  it('découpe en tiers', () => {
    const w = openApp('a')!;
    snapTo(w, 'c2');
    expect(box(w)).toBe('400px 0px 400px 700px');
  });
});
