import { expect, it } from 'vitest';
import { makePdf } from './pdf';

it('écrit un PDF dont la table des objets est exacte', () => {
  const p = { jpeg: new Uint8Array([0xff, 0xd8, 0x80, 0xff, 0xd9]), w: 1240, h: 1754, dpi: 150 };
  const b = makePdf([p, p]), s = new TextDecoder('latin1').decode(b);
  expect(s.startsWith('%PDF-1.4')).toBe(true);
  expect(s).toContain('/Count 2');
  expect(s).toContain('/MediaBox[0 0 595.20 841.92]');
  const start = +/startxref\n(\d+)/.exec(s)![1];
  expect(s.slice(start, start + 4)).toBe('xref');
  const offs = [...s.slice(start).matchAll(/^(\d{10}) 00000 n/gm)].map(m => +m[1]);
  expect(offs).toHaveLength(8);
  offs.forEach((o, i) => expect(s.slice(o, o + 7)).toBe(`${i + 1} 0 obj`));
});
