import { describe, expect, it } from 'vitest';
import { lignes } from './lignes';

const court = (a: string, b: string) => lignes(a, b)!.map(x => x.t + x.l).join('|');
describe('différences', () => {
  it('montre ce qui n’y est plus et ce qui a été ajouté', () => {
    expect(court('a\nb\nc\nd', 'a\nX\nc\nd\ne')).toBe('=a|-b|+X|=c|=d|+e');
    expect(court('a\nb', 'a\r\nb')).toBe('=a|=b');
    expect(court('', 'x')).toBe('-|+x');
    expect(court('un\ndeux\ntrois', 'deux\ntrois\nun')).toBe('-un|=deux|=trois|+un');
  });
  it('renonce sur deux longs textes sans rapport', () => {
    const l = (p: string) => Array.from({ length: 3000 }, (_, i) => p + i).join('\n');
    expect(lignes(l('a'), l('b'))).toBeNull();
    expect(lignes(l('a'), l('a') + '\nfin')).toHaveLength(3001);
  });
});
