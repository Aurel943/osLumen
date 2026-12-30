import { describe, expect, it } from 'vitest';
import { LAYOUTS, contenir, nextZone, zoneAt, zoneRect } from './snap';

describe('Ancrage en quarts et dispositions', () => {
  it('ancre en quart dans les coins', () => {
    expect(zoneAt(2, 20, 1000, 600)).toBe('tl');
    expect(zoneAt(2, 590, 1000, 600)).toBe('bl');
    expect(zoneAt(998, 10, 1000, 600)).toBe('tr');
    expect(zoneAt(998, 595, 1000, 600)).toBe('br');
    expect(zoneAt(30, 2, 1000, 600)).toBe('tl');
    expect(zoneAt(970, 2, 1000, 600)).toBe('tr');
  });
  it('découpe le bureau sans trou ni chevauchement', () => {
    for (const g of LAYOUTS) {
      const rs = g.map((z) => zoneRect(z, 1001, 713));
      expect(rs.reduce((a, r) => a + r.w * r.h, 0)).toBe(1001 * 713);
    }
    expect(zoneRect('c2', 900, 600)).toEqual({ x: 300, y: 0, w: 300, h: 600 });
    expect(zoneRect('br', 1000, 600)).toEqual({ x: 500, y: 300, w: 500, h: 300 });
  });
  it('enchaîne les raccourcis clavier', () => {
    expect(nextZone(null, false, 'left')).toBe('l');
    expect(nextZone('l', false, 'up')).toBe('tl');
    expect(nextZone('tl', false, 'down')).toBe('l');
    expect(nextZone('l', false, 'down')).toBe('bl');
    expect(nextZone('r', false, 'left')).toBe('restore');
    expect(nextZone('tr', false, 'left')).toBe('tl');
    expect(nextZone(null, false, 'up')).toBe('m');
    expect(nextZone(null, true, 'down')).toBe('restore');
    expect(nextZone(null, false, 'down')).toBe('min');
  });
});

describe('fenêtre plus grande que l’écran', () => {
  const u = { x: 0, y: 0, w: 1440, h: 852 };
  it('laisse celle qui tient', () => { expect(contenir({ x: 10, y: 0, w: 1200, h: 852 }, u)).toBeNull(); });
  it('rétrécit et ramène celle qui dépasse', () => {
    expect(contenir({ x: 2, y: 30, w: 1280, h: 992 }, u)).toEqual({ x: 2, y: 0, w: 1280, h: 852 });
    expect(contenir({ x: -20, y: 252, w: 800, h: 631 }, u)).toEqual({ x: 0, y: 221, w: 800, h: 631 });
    expect(contenir({ x: 0, y: 0, w: 300, h: 300 }, { x: 60, y: 40, w: 900, h: 700 })).toEqual({ x: 60, y: 40, w: 300, h: 300 });
  });
});
