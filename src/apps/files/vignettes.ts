/** Aperçus des images dans Fichiers : préparés seulement quand ils deviennent visibles, quelques-uns à la fois, et gardés en mémoire. */
import { fs, type Path } from '../../fs';
import { mimeOf } from '../../fs/types';

/** Côté d'un aperçu (px), assez pour un écran très dense. */
const SIDE = 160;
/** Au-delà, l'image serait trop longue à lire pour un simple aperçu. */
const MAX_BYTES = 40_000_000;
const KEEP = 600, AT_ONCE = 3;

/** Aperçu prêt, ou '' si l'image ne peut pas être lue. Le plus ancien sort quand il y en a trop. */
const cache = new Map<string, string>();
const queue: (() => Promise<void>)[] = [];
let running = 0;

export const thumbKey = (p: Path, mtime: number, size: number): string => `${p.join('/')}|${mtime}|${size}`;
export const thumbOf = (key: string): string => cache.get(key) ?? '';
/** Dimensions qui tiennent dans le carré, sans agrandir ni déformer. */
export function fit(w: number, h: number, side = SIDE): [number, number] {
  const k = Math.min(1, side / Math.max(w, h));
  return [Math.max(1, Math.round(w * k)), Math.max(1, Math.round(h * k))];
}

async function make(p: Path): Promise<string> {
  const data = await fs().readBytes(p);
  if (data.length > MAX_BYTES) return '';
  const bmp = await createImageBitmap(new Blob([data as BlobPart], { type: mimeOf(p.at(-1)!) }));
  try {
    const c = document.createElement('canvas'); [c.width, c.height] = fit(bmp.width, bmp.height);
    const x = c.getContext('2d')!; x.imageSmoothingQuality = 'high'; x.drawImage(bmp, 0, 0, c.width, c.height);
    return c.toDataURL('image/webp', 0.8);
  } finally { bmp.close(); }
}
function next(): void {
  while (running < AT_ONCE && queue.length) { running++; void queue.shift()!().finally(() => { running--; next(); }); }
}

/** Suit les images d'une grille : `find` donne le chemin et la clé d'un élément, `show` reçoit l'aperçu. */
export function watchThumbs(root: HTMLElement, find: (el: HTMLElement) => { path: Path; key: string; size: number } | null, show: (el: HTMLElement, url: string) => void, quoi = '.fi[data-img]'): { /** Suit toutes les images, ou en plus celles de `neufs`. */ scan(neufs?: HTMLElement[]): void; stop(): void } {
  if (!('IntersectionObserver' in window)) return { scan: () => {}, stop: () => {} };
  const io = new IntersectionObserver(l => {
    for (const { isIntersecting, target } of l) {
      // Retiré de la page par le défilement : il n'est plus à suivre.
      if (!isIntersecting) { if (!target.isConnected) io.unobserve(target); continue; }
      const el = target as HTMLElement, f = find(el);
      io.unobserve(el);
      if (!f || f.size > MAX_BYTES) continue;
      // Préparé entre-temps, par exemple pour une autre fenêtre.
      const pret = () => { const u = cache.get(f.key); if (u && el.isConnected && !el.querySelector('img')) show(el, u); return u !== undefined; };
      if (pret()) continue;
      queue.push(async () => {
        // Dossier quitté entre-temps : inutile de lire l'image.
        if (!el.isConnected || pret()) return;
        const url = await make(f.path).catch(() => '');
        cache.set(f.key, url);
        if (cache.size > KEEP) cache.delete(cache.keys().next().value!);
        if (url && el.isConnected) show(el, url);
      });
    }
    next();
  }, { root, rootMargin: '120px' });
  return { scan: neufs => { if (!neufs) io.disconnect(); (neufs?.filter(x => x.matches(quoi)) ?? root.querySelectorAll<HTMLElement>(quoi)).forEach(x => io.observe(x)); }, stop: () => io.disconnect() };
}
