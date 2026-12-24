// @vitest-environment jsdom
import { describe, expect, it } from 'vitest';
import liste from './emojis.json';
import { chercher, recents } from './emojis';
import { plier } from '../fs/texte';

const tous = (liste as unknown as [string, string[]][]).flatMap(([, l]) => l.map(x => { const [e, nom, m = ''] = x.split('|'); return { e, nom, q: plier(`${nom} ${m}`) }; }));

describe('émojis', () => {
  it('se cherchent en français, avec ou sans accents', () => {
    expect(chercher(tous, 'cœur rouge').map(x => x.e)).toContain('❤️');
    expect(chercher(tous, 'fusee')[0].e).toBe('🚀');
    expect(chercher(tous, 'drapeau france').map(x => x.e)).toContain('🇫🇷');
    expect(chercher(tous, 'zzzz')).toEqual([]);
  });
  it('gardent les derniers utilisés, sans doublon', () => {
    expect(recents(['🚀', '😀'], '😀')).toEqual(['😀', '🚀']);
    expect(recents(Array.from({ length: 30 }, (_, i) => String(i)), 'x')).toHaveLength(27);
  });
});
