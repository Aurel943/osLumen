// @vitest-environment jsdom
import { describe, it, expect, beforeEach, vi } from 'vitest';
import { on } from '../core/bus';
import type { AppDef } from './types';
import { W, close, focus, getActive, initWM, minimize, openApp, resetWM, restore, setApps, toggleMax, topWin } from './wm';

const init = vi.fn();
const app = (n: string, extra: Partial<AppDef> = {}): AppDef => ({ n, c: '#000', g: '', w: 400, h: 300, init, ...extra });

document.body.innerHTML = '<div id="wins"></div><div id="snap" hidden></div>';
setApps({ a: app('Alpha'), b: app('Bêta'), solo: app('Solo', { single: true }), boom: app('Boom', { init: () => { throw new Error('panne'); } }) });
initWM(document.getElementById('wins')!);

let changes = 0;
on('wm:change', () => changes++);

beforeEach(() => { vi.useFakeTimers(); resetWM(); init.mockClear(); changes = 0; });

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
