import { describe, expect, it } from 'vitest';
import { autoZoom, realZoom, restZoom } from './habillage';

describe('taille automatique', () => {
  it('agrandit seulement les écrans très fins', () => {
    expect(autoZoom(2880, 1800)).toBe(200); // Mac Retina
    expect(autoZoom(3840, 2160)).toBe(200);
    expect(autoZoom(1440, 900)).toBe(100);
    expect(autoZoom(2560, 1440)).toBe(100);
    expect(autoZoom(1440, 2560)).toBe(100); // écran tourné
  });
  it('partage la taille entre l’échelle du système et le zoom', () => { expect([100, 150, 200, 250].map(restZoom)).toEqual([1, 1.5, 1, 1.25]); });
  it('laisse la taille choisie', () => { expect(realZoom(125)).toBe(125); expect(realZoom(0)).toBe(100); });
});
