// @vitest-environment jsdom
import { afterEach, describe, expect, it } from 'vitest';
import { decouper, entre, sous } from './decoupe';

afterEach(() => { document.body.innerHTML = ''; });
const pointeur = (t: Element, type: string, x: number, y: number, button = 0) => t.dispatchEvent(new MouseEvent(type, { clientX: x, clientY: y, button, bubbles: true }));

describe('zone de capture', () => {
  it('se trace dans tous les sens, sans sortir de l’écran', () => {
    expect(entre(50, 60, 10, 20, 100, 100)).toEqual({ x: 10, y: 20, w: 40, h: 40 });
    expect(entre(-5, 10, 500, 500, 100, 80)).toEqual({ x: 0, y: 10, w: 100, h: 70 });
  });
  it('vise la fenêtre la plus haute', () => {
    const l = [{ x: 20, y: 20, w: 40, h: 40 }, { x: 0, y: 0, w: 200, h: 90 }];
    expect(sous(l, 30, 30, 100, 100)).toEqual(l[0]);
    expect(sous(l, 5, 5, 100, 100)).toEqual({ x: 0, y: 0, w: 100, h: 90 });
    expect(sous(l, 5, 95, 100, 100)).toBeNull();
  });
  it('rend la fenêtre cliquée, la zone glissée, ou rien avec Échap', async () => {
    HTMLElement.prototype.setPointerCapture = () => {};
    const f = { x: 10, y: 10, w: 50, h: 50 }, c = () => document.createElement('canvas');
    let p = decouper(c(), [f]), o = document.querySelector('#decoupe')!;
    pointeur(o, 'pointerdown', 20, 20); pointeur(o, 'pointerup', 20, 20);
    expect(await p).toEqual(f);
    p = decouper(c(), [f]); o = document.querySelector('#decoupe')!;
    pointeur(o, 'pointerdown', 100, 100); pointeur(o, 'pointermove', 160, 130); pointeur(o, 'pointerup', 160, 130);
    expect(await p).toEqual({ x: 100, y: 100, w: 60, h: 30 });
    p = decouper(c(), []);
    document.dispatchEvent(new KeyboardEvent('keydown', { key: 'Escape' }));
    expect(await p).toBeNull();
    expect(document.querySelector('#decoupe')).toBeNull();
  });
});
