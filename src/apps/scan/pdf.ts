/** Page d'un document numérisé : image JPEG, dimensions en pixels et résolution (points par pouce). */
export interface Page { jpeg: Uint8Array; w: number; h: number; dpi: number }

/** Document PDF dont chaque page est une image, à la taille du papier d'origine. */
export function makePdf(pages: Page[]): Uint8Array {
  const enc = new TextEncoder(), parts: Uint8Array[] = [], offs: number[] = [];
  let at = 0;
  const put = (x: string | Uint8Array) => { const b = typeof x === 'string' ? enc.encode(x) : x; parts.push(b); at += b.length; };
  const obj = (n: number, body: () => void) => { offs[n] = at; put(`${n} 0 obj\n`); body(); put('\nendobj\n'); };
  put('%PDF-1.4\n%'); put(new Uint8Array([0xe2, 0xe3, 0xcf, 0xd3])); put('\n');
  const n = pages.length, pt = (px: number, dpi: number) => (px / dpi * 72).toFixed(2);
  obj(1, () => put('<</Type/Catalog/Pages 2 0 R>>'));
  obj(2, () => put(`<</Type/Pages/Count ${n}/Kids[${pages.map((_, i) => `${3 + i * 3} 0 R`).join(' ')}]>>`));
  pages.forEach((p, i) => {
    const k = 3 + i * 3, W = pt(p.w, p.dpi), H = pt(p.h, p.dpi), draw = `q ${W} 0 0 ${H} 0 0 cm /I Do Q`;
    obj(k, () => put(`<</Type/Page/Parent 2 0 R/MediaBox[0 0 ${W} ${H}]/Resources<</XObject<</I ${k + 1} 0 R>>>>/Contents ${k + 2} 0 R>>`));
    obj(k + 1, () => { put(`<</Type/XObject/Subtype/Image/Width ${p.w}/Height ${p.h}/ColorSpace/DeviceRGB/BitsPerComponent 8/Filter/DCTDecode/Length ${p.jpeg.length}>>stream\n`); put(p.jpeg); put('\nendstream'); });
    obj(k + 2, () => put(`<</Length ${draw.length}>>stream\n${draw}\nendstream`));
  });
  const start = at, total = 3 + n * 3;
  put(`xref\n0 ${total}\n0000000000 65535 f \n${offs.slice(1).map(o => `${String(o).padStart(10, '0')} 00000 n \n`).join('')}trailer\n<</Size ${total}/Root 1 0 R>>\nstartxref\n${start}\n%%EOF\n`);
  const out = new Uint8Array(at); let o = 0;
  for (const p of parts) { out.set(p, o); o += p.length; }
  return out;
}
