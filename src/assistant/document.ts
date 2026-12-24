/** Texte d'un document donné à l'assistant : fichiers texte et PDF. */
import { fs, type Path } from '../fs';
import { isTextName } from '../fs/textNames';
import { LONG } from './consignes';

export const lisible = (n: string): boolean => /\.pdf$/i.test(n) || (/\./.test(n) && isTextName(n));
/** Début du document, et s'il en manque. */
export async function lireDocument(p: Path): Promise<{ texte: string; coupe: boolean }> {
  const nom = p.at(-1)!;
  if (!/\.pdf$/i.test(nom)) { const t = await fs().readText(p); return { texte: t, coupe: t.length > LONG }; }
  const pdfjs = await import('pdfjs-dist');
  pdfjs.GlobalWorkerOptions.workerSrc = (await import('pdfjs-dist/build/pdf.worker.min.mjs?url')).default;
  const task = pdfjs.getDocument({ data: await fs().readBytes(p) });
  try {
    const d = await task.promise; let t = '', i = 1;
    for (; i <= d.numPages && t.length <= LONG; i++) t += (await (await d.getPage(i)).getTextContent()).items.map(x => ('str' in x ? x.str + (x.hasEOL ? '\n' : ' ') : '')).join('') + '\n';
    if (!t.trim()) throw new Error('Ce PDF ne contient pas de texte (pages numérisées ?).');
    return { texte: t, coupe: t.length > LONG || i <= d.numPages };
  } finally { void task.destroy(); }
}
