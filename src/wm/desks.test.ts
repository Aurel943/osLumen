// @vitest-environment jsdom
import { describe, it, expect, beforeEach, vi } from 'vitest';
import type { AppDef } from './types';
import { addDesk, curDesk, deskCount, deskWins, focus, getActive, initWM, moveToDesk, openApp, removeDesk, resetWM, setApps, switchDesk, topWin } from './wm';

const app = (n: string, extra: Partial<AppDef> = {}): AppDef => ({ n, c: '#000', g: '', w: 400, h: 300, init: () => {}, ...extra });
document.body.innerHTML = '<div id="wins"></div><div id="snap" hidden></div>';
setApps({ a: app('Alpha'), b: app('Bêta'), solo: app('Solo', { single: true }) });
initWM(document.getElementById('wins')!);
beforeEach(() => { vi.useFakeTimers(); resetWM(); });

const away = (w: { el: HTMLElement }) => w.el.classList.contains('away');

describe('bureaux virtuels', () => {
  it('ouvre les fenêtres sur le bureau affiché et cache celles des autres', () => {
    const w1 = openApp('a')!;
    switchDesk(addDesk());
    expect(curDesk()).toBe(1);
    expect(away(w1)).toBe(true);
    const w2 = openApp('b')!;
    expect(w2.desk).toBe(1);
    expect(deskWins().map(w => w.id)).toEqual([w2.id]);
    expect(topWin()).toBe(w2);
    switchDesk(0);
    expect(away(w1)).toBe(false);
    expect(away(w2)).toBe(true);
    expect(getActive()).toBe(w1);
  });

  it('activer une fenêtre d’un autre bureau affiche ce bureau', () => {
    const w1 = openApp('a')!;
    switchDesk(addDesk());
    focus(w1);
    expect(curDesk()).toBe(0);
    expect(getActive()).toBe(w1);
    // Appli à fenêtre unique : la rouvrir depuis un autre bureau ramène son bureau.
    const s = openApp('solo')!;
    switchDesk(1);
    expect(openApp('solo')).toBe(s);
    expect(curDesk()).toBe(0);
  });

  it('déplace une fenêtre vers un autre bureau, créé au besoin', () => {
    const w1 = openApp('a')!, w2 = openApp('b')!;
    moveToDesk(w2, 1);
    expect(deskCount()).toBe(2);
    expect(away(w2)).toBe(true);
    expect(getActive()).toBe(w1);
  });

  it('supprimer un bureau envoie ses fenêtres sur le bureau voisin', () => {
    const w1 = openApp('a')!;
    addDesk(); addDesk();
    const w2 = openApp('b')!; moveToDesk(w2, 2);
    switchDesk(2);
    removeDesk(1);
    expect(deskCount()).toBe(2);
    expect(w2.desk).toBe(1);
    expect(curDesk()).toBe(1);
    removeDesk(0);
    expect(deskCount()).toBe(1);
    expect([w1.desk, w2.desk]).toEqual([0, 0]);
    expect(away(w1) || away(w2)).toBe(false);
    removeDesk(0); // le dernier bureau reste
    expect(deskCount()).toBe(1);
  });
});
