import './viewer.css';
import { $ } from '../../core/dom';
import { fs } from '../../fs';
import type { Win } from '../../wm/wm';

/** Visionneuse d'images. */
export function initViewer(w: Win, path?: unknown): void {
  const p = Array.isArray(path) ? path as string[] : null;
  w.title((p ? p.at(-1) : 'Image') + ' – Visionneuse');
  w.body.innerHTML = '<div class="vw"><img alt=""></div>';
  const im = $<HTMLImageElement>('img', w.body);
  im.alt = p ? p.at(-1)! : '';
  if (p) fs().readImage(p).then(u => { if (/^data:image\//.test(u)) im.src = u; }, () => { /* image illisible : cadre vide */ });
}
