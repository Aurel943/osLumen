import { expect, it } from 'vitest';
import { deballer, emballer, lireCle, ouvrirMessage, sceller } from './protocole';

const cle = Uint8Array.from({ length: 32 }, (_, i) => i), sel = Uint8Array.from({ length: 12 }, (_, i) => 100 + i);
const m = { json: { op: 'texte' }, data: new TextEncoder().encode('abc') };
it('scelle comme telephone.rs', () => {
  const s = sceller(cle, m, null, sel);
  // Vecteur commun avec src-tauri/src/telephone.rs.
  expect([...s].map(b => b.toString(16).padStart(2, '0')).join('')).toBe('6465666768696a6b6c6d6e6f3411bbc4e3871922d9e4370b97f1acf652bbf356fcbd83ec51790f97028e14cfbd34250439');
  expect(ouvrirMessage(cle, s)).toEqual(m);
  expect(() => ouvrirMessage(cle, s, sel)).toThrow();
  s[20] ^= 1; expect(() => ouvrirMessage(cle, s)).toThrow();
});
it('emballe et lit la clé de l’adresse', () => {
  expect(deballer(emballer({ json: { nom: 'été' }, data: new Uint8Array(3) }))).toEqual({ json: { nom: 'été' }, data: new Uint8Array(3) });
  expect(() => deballer(Uint8Array.from([0, 0, 1, 0, 1]))).toThrow();
  expect(lireCle('AAECAwQFBgcICQoLDA0ODxAREhMUFRYXGBkaGxwdHh8')).toEqual(cle);
  expect(lireCle('')).toBeNull(); expect(lireCle('#demo')).toBeNull();
});
