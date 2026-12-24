// @vitest-environment jsdom
import { expect, it, vi } from 'vitest';
vi.hoisted(() => { window.matchMedia = (() => ({ matches: false, addEventListener: () => { /* rien */ } })) as never; });
import { formater, nomRefuse } from './formater';

it('noms de disque', () => {
  expect(nomRefuse('PHOTOS 1', 'vfat')).toBe('');
  expect(nomRefuse('Été', 'exfat')).toBe('');
  for (const [n, g] of [['Été', 'vfat'], ['', 'exfat'], ['a/b', 'exfat'], ['-x', 'vfat'], ['douze lettres', 'exfat']]) expect(nomRefuse(n, g), n).not.toBe('');
});
it('redit le disque, et Annuler ne touche à rien', () => {
  formater(document.body, { id: '/dev/sdb1', disk: '/dev/sdb', name: 'CLE <ANA>', size: 16e9, free: 0, mount: null, seg: null, usable: true, encrypted: false });
  const d = document.querySelector('.dlg')!;
  expect(d.textContent).toContain('CLE <ANA>');
  expect(d.textContent).toContain('sera effacé, sans retour possible');
  d.querySelector<HTMLButtonElement>('[data-non]')!.click();
  expect(document.querySelector('.dlg')).toBeNull();
});
