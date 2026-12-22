import './viewer.css';
import { $ } from '../../core/dom';
import { fs } from '../../fs';
import { openApp, type Win } from '../../wm/wm';
import { printNode } from '../../system/print';
import { toast } from '../../shell/toast';

/** Visionneuse d'images, avec impression et modification dans Dessin. */
export function initViewer(w: Win, path?: unknown): void {
  const p = Array.isArray(path) ? path as string[] : null;
  w.title((p ? p.at(-1) : 'Image') + ' – Visionneuse');
  w.body.innerHTML = '<div class="vwx"><div class="fbar"><button data-a="edit" disabled>Modifier dans Dessin</button><button data-a="print" disabled>Imprimer</button><span class="sp"></span><span class="vwi"></span></div><div class="vw"><img alt=""></div></div>';
  const im = $<HTMLImageElement>('img', w.body);
  im.alt = p ? p.at(-1)! : '';
  im.onload = () => {
    w.body.querySelectorAll<HTMLButtonElement>('.fbar button').forEach(b => { b.disabled = false; });
    $('.vwi', w.body).textContent = `${im.naturalWidth} × ${im.naturalHeight}`;
  };
  $('.fbar', w.body).onclick = e => {
    const a = (e.target as Element).closest<HTMLElement>('[data-a]')?.dataset.a;
    if (a === 'edit') openApp('paint', p);
    if (a === 'print') {
      const d = document.createElement('div'), i = new Image();
      d.className = 'une'; i.src = im.src; d.append(i);
      printNode(d, `margin:10mm;size:${im.naturalWidth > im.naturalHeight ? 'landscape' : 'portrait'}`).catch(x => toast('Impression impossible', String(x), 'error'));
    }
  };
  if (p) fs().readImage(p).then(u => { if (/^data:image\//.test(u)) im.src = u; }, () => { /* image illisible : cadre vide */ });
}
