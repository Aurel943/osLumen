import './pdf.css';
import { $, esc } from '../../core/dom';
import { G } from '../../core/glyphs';
import { fs, type Path } from '../../fs';
import { pageRange, printNode } from '../../system/print';
import { ask } from '../../wm/dialog';
import { toast } from '../../shell/toast';
import { inTauri } from '../../core/env';
import type { Win } from '../../wm/wm';
import type { PDFDocumentLoadingTask, PDFDocumentProxy } from 'pdfjs-dist';

/** Lecteur PDF (pdf.js) : défilement des pages, zoom, page courante. */
export function initPdf(w: Win, arg?: unknown): void {
  let task: PDFDocumentLoadingTask | null = null, doc: PDFDocumentProxy | null = null, zoom = 1, fit = true, gen = 0;
  w.body.innerHTML = `<div class="pdfv"><div class="bar"><span class="pg">—</span><span class="sp"></span><button data-print hidden>Imprimer</button>
<button data-z="-" aria-label="Zoom arrière">−</button><button data-z="fit" class="zv">Ajusté</button><button data-z="+" aria-label="Zoom avant">+</button></div>
<div class="pages"><div class="empty"><svg viewBox="0 0 24 24">${G.pdf}</svg><p>Ouvrez un PDF depuis Fichiers${inTauri() ? '' : ', ou choisissez-en un sur cet appareil'}.</p>
${inTauri() ? '' : '<label class="pick">Choisir un PDF<input type="file" accept="application/pdf,.pdf" hidden></label>'}</div></div></div>`;
  const pages = $('.pages', w.body), pg = $('.pg', w.body), zv = $('.zv', w.body), prn = $<HTMLButtonElement>('[data-print]', w.body);

  const scale = async () => {
    if (!fit || !doc) return zoom;
    const vp = (await doc.getPage(1)).getViewport({ scale: 1 });
    return Math.max(.25, (pages.clientWidth - 40) / vp.width);
  };
  const layout = async () => {
    if (!doc) return;
    const g = ++gen, s = await scale();
    zv.textContent = fit ? 'Ajusté' : Math.round(s * 100) + ' %';
    pages.innerHTML = '';
    for (let i = 1; i <= doc.numPages; i++) {
      const vp = (await doc.getPage(i)).getViewport({ scale: s });
      if (g !== gen) return;
      const c = document.createElement('canvas');
      c.dataset.n = String(i); c.style.width = vp.width + 'px'; c.style.height = vp.height + 'px';
      pages.append(c); io.observe(c);
    }
  };
  // Rendu à la demande : seules les pages visibles sont dessinées.
  const io = new IntersectionObserver(es => es.forEach(async en => {
    const c = en.target as HTMLCanvasElement;
    if (!en.isIntersecting || c.dataset.done === String(gen) || !doc) return;
    c.dataset.done = String(gen);
    const page = await doc.getPage(+c.dataset.n!), s = await scale(), dpr = devicePixelRatio || 1;
    const vp = page.getViewport({ scale: s * dpr });
    c.width = vp.width; c.height = vp.height;
    await page.render({ canvasContext: c.getContext('2d')!, viewport: vp, canvas: c }).promise.catch(() => {});
  }), { root: pages, rootMargin: '400px' });
  pages.onscroll = () => {
    if (!doc) return;
    const mid = pages.scrollTop + pages.clientHeight / 3;
    const c = [...pages.querySelectorAll<HTMLCanvasElement>('canvas')].find(x => x.offsetTop + x.offsetHeight > mid);
    pg.textContent = `Page ${c?.dataset.n ?? 1} sur ${doc.numPages}`;
  };

  const load = async (data: Uint8Array, name: string) => {
    w.title(`${name} – Lecteur PDF`);
    pages.innerHTML = '<p class="msg">Ouverture…</p>';
    try {
      const pdfjs = await import('pdfjs-dist');
      pdfjs.GlobalWorkerOptions.workerSrc = (await import('pdfjs-dist/build/pdf.worker.min.mjs?url')).default;
      task?.destroy();
      task = pdfjs.getDocument({ data });
      doc = await task.promise;
      pg.textContent = `Page 1 sur ${doc.numPages}`;
      prn.hidden = false;
      await layout();
    } catch (e) {
      pages.innerHTML = `<p class="msg">Ce PDF ne peut pas être ouvert (${esc(e instanceof Error ? e.message : e)}).</p>`;
    }
  };

  /** Pages dessinées une par une à environ 200 points par pouce, puis confiées à la fenêtre d'impression. */
  const print = async (d: PDFDocumentProxy, list: number[]) => {
    prn.disabled = true;
    const box = document.createElement('div'), urls: string[] = [];
    box.className = 'pdfp';
    try {
      const first = (await d.getPage(list[0])).getViewport({ scale: 1 }), mm = (x: number) => (x / 72 * 25.4).toFixed(1);
      for (const [i, n] of list.entries()) {
        prn.textContent = `Préparation ${i + 1}/${list.length}`;
        const page = await d.getPage(n), v1 = page.getViewport({ scale: 1 });
        const vp = page.getViewport({ scale: Math.min(200 / 72, 4000 / Math.max(v1.width, v1.height)) }), c = document.createElement('canvas');
        c.width = vp.width; c.height = vp.height;
        await page.render({ canvasContext: c.getContext('2d')!, viewport: vp, canvas: c, intent: 'print' }).promise;
        const b = await new Promise<Blob | null>(r => c.toBlob(r, 'image/jpeg', .92));
        c.width = c.height = 0;
        if (!b) throw new Error(`page ${n} impossible à préparer`);
        const im = new Image(); im.src = URL.createObjectURL(b); urls.push(im.src); box.append(im);
      }
      await printNode(box, `margin:0;size:${mm(first.width)}mm ${mm(first.height)}mm`, urls);
    } catch (e) { toast('Impression impossible', e instanceof Error ? e.message : String(e), 'error'); }
    prn.disabled = false; prn.textContent = 'Imprimer';
  };
  const MAX = 100;
  prn.onclick = () => {
    const d = doc; if (!d) return;
    if (d.numPages === 1) { void print(d, [1]); return; }
    ask(w.el, `Pages à imprimer (par exemple 1-3, 5), sur ${d.numPages}`, `1-${Math.min(MAX, d.numPages)}`, v => {
      const l = pageRange(v, d.numPages);
      if (!l) toast('Pages non comprises', `Indiquez des numéros de 1 à ${d.numPages}, par exemple 1-3, 5.`);
      else if (l.length > MAX) toast('Trop de pages à la fois', `${MAX} pages au plus par impression.`);
      else void print(d, l);
    });
  };
  w.body.querySelector('.bar')!.addEventListener('click', e => {
    const z = (e.target as HTMLElement).closest<HTMLElement>('[data-z]')?.dataset.z; if (!z || !doc) return;
    if (z === 'fit') fit = true;
    else { scale().then(s => { zoom = Math.min(4, Math.max(.25, (fit ? s : zoom) * (z === '+' ? 1.2 : 1 / 1.2))); fit = false; layout(); }); return; }
    layout();
  });
  w.body.addEventListener('change', async e => {
    const f = (e.target as HTMLInputElement).files?.[0]; if (f) load(new Uint8Array(await f.arrayBuffer()), f.name);
  });
  let rt = 0;
  w.onresize = () => { if (fit) { clearTimeout(rt); rt = window.setTimeout(layout, 200); } };
  w.onclose = () => { io.disconnect(); task?.destroy(); };

  if (Array.isArray(arg)) {
    const p = arg as Path;
    fs().readBytes(p).then(b => load(b, p.at(-1)!), () => { pages.innerHTML = `<p class="msg">Impossible de lire « ${esc(p.at(-1))} ».</p>`; });
  }
}
