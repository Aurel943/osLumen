// @vitest-environment jsdom
import { expect, it, vi } from 'vitest';
vi.hoisted(() => { window.matchMedia = (() => ({ matches: false, addEventListener: () => { /* rien */ } })) as never; });
import { decrire, montrerNiveau } from './niveau';

it('indicateur de volume et de luminosité', () => {
  expect(decrire({ quoi: 'son', valeur: 40, muet: false, sens: 1 })).toMatchObject({ titre: 'Volume', texte: '40 %', pc: 40 });
  expect(decrire({ quoi: 'son', valeur: 40, muet: true, sens: 0 })).toMatchObject({ texte: 'Muet', pc: 0 });
  montrerNiveau({ quoi: 'lum', valeur: 75, muet: false, sens: 1 }); montrerNiveau({ quoi: 'lum', valeur: 80, muet: false, sens: 1 });
  const e = document.querySelectorAll('#niv');
  expect(e).toHaveLength(1);
  expect(e[0].getAttribute('aria-label')).toBe('Luminosité : 80 %');
});
