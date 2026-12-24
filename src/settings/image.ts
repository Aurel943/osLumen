/** Images choisies par la personne : son fond d'écran (IndexedDB, partagé avec les autres écrans) et sa photo de profil. */
import { wallURL } from './state';

const BASE = 'lumen-images', TABLE = 'images', FOND = 'fond';
let url = '';

function base(): Promise<IDBDatabase> {
  return new Promise((ok, ko) => {
    const r = indexedDB.open(BASE, 1);
    r.onupgradeneeded = () => r.result.createObjectStore(TABLE);
    r.onsuccess = () => ok(r.result); r.onerror = () => ko(r.error);
  });
}
async function table<T>(mode: IDBTransactionMode, f: (o: IDBObjectStore) => IDBRequest<T>): Promise<T> {
  const db = await base();
  try {
    return await new Promise((ok, ko) => {
      const t = db.transaction(TABLE, mode), r = f(t.objectStore(TABLE));
      t.oncomplete = () => ok(r.result); t.onerror = t.onabort = () => ko(t.error);
    });
  } finally { db.close(); }
}

/** Taille qui couvre `w` × `h` sans déformer ni agrandir. */
export function couvrir(iw: number, ih: number, w: number, h: number): [number, number] {
  const k = Math.min(1, Math.max(w / iw, h / ih));
  return [Math.max(1, Math.round(iw * k)), Math.max(1, Math.round(ih * k))];
}
async function reduire(src: Blob, w: number, h: number, carre: boolean, q: number): Promise<HTMLCanvasElement> {
  const b = await createImageBitmap(src).catch(() => { throw new Error('image illisible'); });
  try {
    const c = document.createElement('canvas'), [cw, ch] = couvrir(b.width, b.height, w, h);
    [c.width, c.height] = carre ? [q, q] : [cw, ch];
    const x = c.getContext('2d')!; x.imageSmoothingQuality = 'high';
    if (carre) { const m = Math.min(b.width, b.height); x.drawImage(b, (b.width - m) / 2, (b.height - m) / 2, m, m, 0, 0, q, q); } else x.drawImage(b, 0, 0, cw, ch);
    return c;
  } finally { b.close(); }
}

/** Valeur CSS du fond d'écran : -1 est la photo de la personne. */
export const fondCSS = (i: number): string => (i < 0 && url ? `url("${url}")` : wallURL(i));
export const aFond = (): boolean => !!url;
/** Relit la photo rangée ; faux s'il n'y en a pas. */
export async function chargerFond(): Promise<boolean> {
  const b = await table('readonly', o => o.get(FOND) as IDBRequest<Blob | ArrayBuffer | undefined>).catch(() => undefined);
  if (url) URL.revokeObjectURL(url);
  // Rangée en octets : certains moteurs web relisent mal un Blob d'une session à l'autre.
  url = b ? URL.createObjectURL(b instanceof Blob ? b : new Blob([b], { type: 'image/jpeg' })) : '';
  return !!url;
}
/** Range une copie de la photo, à la taille d'un écran 4K au plus. */
export async function choisirFond(src: Blob): Promise<void> {
  const c = await reduire(src, 3840, 2160, false, 0);
  const b = await new Promise<Blob | null>(ok => c.toBlob(ok, 'image/jpeg', .9));
  if (!b) throw new Error('image illisible');
  const octets = await b.arrayBuffer();
  await table('readwrite', o => o.put(octets, FOND));
  await chargerFond();
}
/** Photo de profil : petite image carrée, gardée avec les réglages. */
export const faireAvatar = async (src: Blob): Promise<string> => (await reduire(src, 0, 0, true, 160)).toDataURL('image/jpeg', .88);
