import './viewer.css';
import { $ } from '../../core/dom';
import { node } from '../../fs/state';
import type { Win } from '../../wm/wm';

/** Visionneuse d'images (data: URI uniquement). */
export function initViewer(w: Win, path?: unknown): void {
  const p = Array.isArray(path) ? path as string[] : null, n = p && node(p);
  w.title((p ? p.at(-1) : 'Image') + ' – Visionneuse');
  w.body.innerHTML = '<div class="vw"><img alt=""></div>';
  const im = $<HTMLImageElement>('img', w.body);
  if (n && n.t === 'img' && /^data:image\//.test(n.c)) im.src = n.c;
  im.alt = p ? p.at(-1)! : '';
}
