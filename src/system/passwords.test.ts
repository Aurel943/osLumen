import { describe, expect, it } from 'vitest';
import { generate, siteOf } from './passwords';

describe('mots de passe', () => {
  it('invente des mots de passe variés', () => {
    const a = generate(), b = generate(12);
    expect(a).toHaveLength(20);
    expect(b).toHaveLength(12);
    expect(a).not.toBe(generate());
    for (const s of [a, b]) for (const r of [/[a-z]/, /[A-Z]/, /\d/, /[-_!?*+]/]) expect(s).toMatch(r);
    expect(a + b).not.toMatch(/[lO01]/);
  });
  it('reconnaît le site d’une adresse', () => {
    expect(siteOf('https://www.Exemple.fr/connexion?x=1')).toBe('exemple.fr');
    expect(siteOf('localhost:3000')).toBe('localhost:3000');
    for (const x of ['', 'a b', 'ftp://x.fr', 'https://']) expect(siteOf(x)).toBeNull();
  });
});
