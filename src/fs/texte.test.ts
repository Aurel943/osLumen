import { describe, expect, it } from 'vitest';
import { decoderTexte, formeTexte, rendreForme, memeNom, nomRefuse, plier } from './texte';

describe('caractères spéciaux', () => {
  it('lit les textes UTF-8, UTF-16 et Windows-1252', () => {
    const t = 'Café, crème brûlée — 20 € œuf « déjà »';
    expect(decoderTexte(new TextEncoder().encode(t))).toBe(t);
    expect(decoderTexte(new Uint8Array([0xef, 0xbb, 0xbf, ...new TextEncoder().encode('é')]))).toBe('é');
    expect(decoderTexte(new Uint8Array([0xff, 0xfe, 0xe9, 0x00, 0x20, 0x00]))).toBe('é ');
    // « Ancien fichier Windows » : é = E9, € = 80, œ = 9C.
    expect(decoderTexte(new Uint8Array([0x63, 0x61, 0x66, 0xe9, 0x20, 0x80, 0x20, 0x9c]))).toBe('café € œ');
  });

  it('accepte les accents et refuse les caractères interdits', () => {
    for (const n of ['Été 2026.txt', 'L’œuvre (copie) #2 & co.md', 'données ✨.png', 'a b']) expect(nomRefuse(n)).toBeNull();
    expect(nomRefuse('a/b')).toContain('« / »');
    expect(nomRefuse('quoi?.txt')).toContain('« ? »');
    expect(nomRefuse('  ')).toBe('le nom est vide');
    expect(nomRefuse('fin.')).toContain('finir');
    expect(nomRefuse('CON.txt')).toContain('Windows');
    expect(nomRefuse('x\u0007')).toContain('invisible');
    expect(memeNom('e\u0301t\u00e9', '\u00e9t\u00e9')).toBe(true);
  });

  it('recherche sans accents', () => {
    expect(plier('Été à Noël — Œuvre')).toBe('ete a noel — oeuvre');
    expect(plier('Cafe\u0301')).toBe('cafe');
  });
});

it('rend au fichier ses fins de ligne et sa marque', () => {
  const tour = (s: string) => { const b = new TextEncoder().encode(s), t = decoderTexte(b); return rendreForme(t.replace(/\r\n?/g, '\n'), formeTexte(b, t)); };
  for (const s of ['a\r\nb\r\n', 'a\nb', '\ufeffa\r\nb', 'a\rb', 'seul', '']) expect(tour(s)).toBe(s);
  expect(tour('a\r\nb\r\nc\n')).toBe('a\r\nb\r\nc\r\n');
});
