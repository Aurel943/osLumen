import './pdf.css';
import { $, esc, h } from '../../core/dom';
import { G } from '../../core/glyphs';
import { fs, type Path } from '../../fs';
import { pageRange, printNode } from '../../system/print';
import { ask, askSecret } from '../../wm/dialog';
import { toast } from '../../shell/toast';
import { inTauri } from '../../core/env';
import { choisir } from '../choisir';
import { menu } from '../../shell/contextmenu';
import { remember } from '../../shell/clipboard';
import { assembler, morceaux, motif, plierPage, trouver, type Hit, type Plie, type Texte } from './chercher';
import { suivreSelection } from './selection';
import type { Win } from '../../wm/wm';
import type { PDFDocumentLoadingTask, PDFDocumentProxy, RenderTask } from 'pdfjs-dist';
import type { TextItem } from 'pdfjs-dist/types/src/display/api';

/** Au-delà, les pages les plus loin de l'écran rendent leur mémoire ; elles sont redessinées quand on y revient. */
const GARDEES = 24;
/** Une page : son cadre, son dessin, son texte à sélectionner, ses surlignages. */
interface Feuille { n: number; w: number; h: number; el: HTMLElement; canvas: HTMLCanvasElement | null; k: number; rendu: RenderTask | null; couche: Promise<HTMLElement[]> | null; divs: HTMLElement[] | null; hl: HTMLElement }
type Page1 = Texte & { p: Plie };

/** Lecteur PDF (pdf.js) : défilement des pages, zoom, page courante, texte à sélectionner et à copier, recherche. */
export function initPdf(w: Win, arg?: unknown): void {
  let task: PDFDocumentLoadingTask | null = null, doc: PDFDocumentProxy | null = null, zoom = 1, fit = true, gen = 0, ech = 1;
  let lib: typeof import('pdfjs-dist') | null = null;
  let feuilles: Feuille[] = [];
  const visibles = new Set<Feuille>();
  w.body.innerHTML = `<div class="pdfv"><div class="bar"><button data-open title="Ctrl + O">Ouvrir…</button><span class="pg"></span><span class="sp"></span><button data-find title="Ctrl + F" hidden>Rechercher</button><button data-print title="Ctrl + P" hidden>Imprimer</button>
<button data-z="-" aria-label="Zoom arrière">−</button><button data-z="fit" class="zv">Ajusté</button><button data-z="+" aria-label="Zoom avant">+</button></div>
<div class="pdfs" role="search" hidden><input class="pq" placeholder="Rechercher dans le document" aria-label="Rechercher dans le document"><span class="nn" aria-live="polite"></span><button data-f="prev" title="Précédent (Maj + Entrée)" aria-label="Précédent">↑</button><button data-f="next" title="Suivant (Entrée)" aria-label="Suivant">↓</button><button data-f="close" title="Fermer (Échap)" aria-label="Fermer la recherche">✕</button></div>
<div class="pages" tabindex="0"><div class="empty"><svg viewBox="0 0 24 24">${G.pdf}</svg><p>Choisissez un document PDF.</p><button class="pick" data-open>Ouvrir…</button>
${inTauri() ? '' : '<label class="pick">Depuis cet appareil…<input type="file" accept="application/pdf,.pdf" hidden></label>'}</div></div></div>`;
  const pages = $('.pages', w.body), pg = $('.pg', w.body), zv = $('.zv', w.body), prn = $<HTMLButtonElement>('[data-print]', w.body), loupe = $<HTMLButtonElement>('[data-find]', w.body);
  const sbar = $('.pdfs', w.body), q = $<HTMLInputElement>('.pq', w.body), nn = $('.nn', sbar);

  const scale = async () => {
    if (!fit || !doc) return zoom;
    const vp = (await doc.getPage(1)).getViewport({ scale: 1 });
    return Math.max(.25, (pages.clientWidth - 40) / vp.width);
  };
  const taille = (f: Feuille) => { f.el.style.width = f.w * ech + 'px'; f.el.style.height = f.h * ech + 'px'; f.el.style.setProperty('--total-scale-factor', String(ech)); };
  /** Page affichée vers le haut de la fenêtre. */
  const courante = (y = pages.scrollTop + pages.clientHeight / 3) => feuilles.find(f => f.el.offsetTop + f.el.offsetHeight > y) ?? feuilles.at(-1);
  /** Met les pages à la bonne taille. Elles sont gardées d'un zoom à l'autre : la sélection et les surlignages restent. */
  const layout = async () => {
    const d = doc; if (!d) return;
    const g = ++gen, s = await scale();
    if (g !== gen) return;
    // Après un zoom, on reste au même endroit du document.
    const y = pages.scrollTop, f0 = courante(y), part = f0 ? (y - f0.el.offsetTop) / f0.el.offsetHeight : 0;
    ech = s;
    zv.textContent = fit ? 'Ajusté' : Math.round(s * 100) + ' %';
    feuilles.forEach(taille);
    if (f0) pages.scrollTop = f0.el.offsetTop + part * f0.el.offsetHeight;
    visibles.forEach(f => void dessiner(f));
    for (let i = feuilles.length + 1; i <= d.numPages; i++) {
      const vp = (await d.getPage(i)).getViewport({ scale: 1 });
      if (g !== gen || d !== doc) return;
      const el = h('div', 'pf'), hl = h('div', 'phl');
      el.dataset.n = String(i); el.append(hl);
      const f: Feuille = { n: i, w: vp.width, h: vp.height, el, canvas: null, k: 0, rendu: null, couche: null, divs: null, hl };
      feuilles.push(f); taille(f); pages.append(el); io.observe(el);
    }
  };
  /** Dessine une page à la taille affichée. Après un zoom, l'ancien dessin reste, étiré, jusqu'à ce que le nouveau soit prêt. */
  const dessiner = async (f: Feuille) => {
    const d = doc, dpr = devicePixelRatio || 1, k = ech * dpr;
    if (!d || f.k === k) return;
    f.k = k; f.rendu?.cancel();
    try {
      const page = await d.getPage(f.n); if (f.k !== k || d !== doc) return;
      const vp = page.getViewport({ scale: k }), c = document.createElement('canvas');
      c.width = vp.width; c.height = vp.height;
      const poser = () => { if (f.canvas) f.canvas.replaceWith(c); else f.el.prepend(c); f.canvas = c; };
      if (!f.canvas) poser();
      f.rendu = page.render({ canvasContext: c.getContext('2d')!, viewport: vp, canvas: c });
      await f.rendu.promise;
      if (f.k !== k) return;
      if (f.canvas !== c) poser();
      await couche(f); marquer(f); alleger();
    } catch { if (f.k === k) f.k = 0; }
  };
  /** Texte invisible posé sur la page, à la place exacte du texte dessiné. */
  const couche = (f: Feuille): Promise<HTMLElement[]> => f.couche ??= (async () => {
    const page = await doc!.getPage(f.n), tc = await page.getTextContent(), el = h('div', 'textLayer');
    garderTexte(f.n, tc.items as TextItem[]);
    const tl = new lib!.TextLayer({ textContentSource: tc, container: el, viewport: page.getViewport({ scale: ech }) });
    await tl.render();
    el.append(h('div', 'fin')); f.el.append(el);
    return f.divs = tl.textDivs;
  })().catch(() => []);
  const alleger = () => {
    const l = feuilles.filter(f => f.canvas && !visibles.has(f)), trop = l.length + visibles.size - GARDEES;
    if (trop <= 0) return;
    const n = courante()?.n ?? 1, s = getSelection(), r = s?.rangeCount && !s.isCollapsed ? s.getRangeAt(0) : null;
    for (const f of l.sort((a, b) => Math.abs(b.n - n) - Math.abs(a.n - n)).slice(0, trop)) {
      f.k = 0; f.rendu?.cancel(); f.canvas!.width = 0; f.canvas!.remove(); f.canvas = null;
      if (!r?.intersectsNode(f.el)) { f.el.querySelector('.textLayer')?.remove(); f.hl.replaceChildren(); f.couche = f.divs = null; }
    }
  };
  // Rendu à la demande : seules les pages visibles sont dessinées.
  const io = new IntersectionObserver(es => es.forEach(en => {
    const f = feuilles[+(en.target as HTMLElement).dataset.n! - 1]; if (!f || f.el !== en.target) return;
    if (!en.isIntersecting) { visibles.delete(f); return; }
    visibles.add(f); marquer(f); void dessiner(f);
  }), { root: pages, rootMargin: '400px' });
  pages.onscroll = () => { if (doc) pg.textContent = `Page ${courante()?.n ?? 1} sur ${doc.numPages}`; };

  const load = async (data: Uint8Array, name: string) => {
    w.title(`${name} – Lecteur PDF`);
    gen++; doc = null; feuilles = []; visibles.clear(); io.disconnect(); textes.clear(); lireTout = null; toutLacher(); fermer(false);
    prn.hidden = loupe.hidden = true; pg.textContent = '';
    pages.innerHTML = '<p class="msg">Ouverture…</p>';
    const g = gen;
    let refuse = false;
    try {
      lib = await import('pdfjs-dist');
      lib.GlobalWorkerOptions.workerSrc = (await import('pdfjs-dist/build/pdf.worker.min.mjs?url')).default;
      if (g !== gen) return;
      void task?.destroy();
      const t = task = lib.getDocument({ data }), d = await (t.onPassword = (rendre: (m: string | Error) => void, raison: number) => {
        if (t !== task) return;
        askSecret(w.el, raison === 2 ? 'Mot de passe incorrect. Réessayez.' : `« ${name} » est protégé par un mot de passe.`, rendre, () => { refuse = true; rendre(new Error('annulé')); });
      }, t.promise);
      if (t !== task) return;
      doc = d; pages.innerHTML = ''; pages.scrollTop = 0;
      pg.textContent = `Page 1 sur ${d.numPages}`;
      prn.hidden = loupe.hidden = false;
      await layout();
    } catch (e) {
      if (doc || g !== gen) return;
      if (refuse) { pages.innerHTML = '<p class="msg">Ce PDF est protégé : il faut son mot de passe pour l’ouvrir.</p>'; return; }
      pages.innerHTML = `<p class="msg">Ce PDF ne peut pas être ouvert (${esc(e instanceof Error ? e.message : e)}).</p>`;
    }
  };

  // ---------------------------------------------------------------- Texte : gardé page par page, pour chercher et tout copier
  const textes = new Map<number, Page1>();
  let lireTout: Promise<void> | null = null;
  const garderTexte = (n: number, l: TextItem[]): Page1 => {
    let x = textes.get(n);
    if (!x) { const y = assembler(l); textes.set(n, x = { ...y, p: plierPage(y.t) }); }
    return x;
  };
  const texteDe = async (d: PDFDocumentProxy, n: number): Promise<Page1> => {
    const x = textes.get(n); if (x) return x;
    const l = await d.getPage(n).then(p => p.getTextContent()).then(t => t.items as TextItem[], () => []);
    return d === doc ? garderTexte(n, l) : { t: '', debuts: [], p: { f: '', pos: null } };
  };

  // ---------------------------------------------------------------- Sélection et copie
  const finSelection = suivreSelection(pages);
  /** « Tout sélectionner » porte sur tout le document, y compris les pages pas encore dessinées. */
  let tout = false;
  const toutLacher = () => { if (tout) { tout = false; pages.classList.remove('tout'); } };
  const toutPrendre = () => {
    const d = doc; if (!d) return;
    getSelection()?.removeAllRanges();
    tout = true; pages.classList.add('tout');
    lireTout ??= (async () => { for (let n = 1; n <= d.numPages && d === doc; n++) await texteDe(d, n); })();
  };
  const choisi = () => { const s = getSelection(); return s?.rangeCount && pages.contains(s.getRangeAt(0).commonAncestorContainer) ? s.toString() : ''; };
  const copier = async (t: string | null) => {
    const d = doc;
    if (t === null) {
      await lireTout; if (!d || d !== doc) return;
      t = Array.from({ length: d.numPages }, (_, i) => textes.get(i + 1)?.t.trim() ?? '').filter(Boolean).join('\n\n');
      if (!t) { toast('Aucun texte à copier', 'Les pages de ce document sont des images.'); return; }
    }
    try { await navigator.clipboard.writeText(t); remember(t); if (tout) toast('Texte du document copié', '', null); }
    catch { toast('Copie impossible', 'Le presse-papiers n’est pas disponible.', 'error'); }
  };
  pages.addEventListener('pointerdown', e => { if (!e.button) toutLacher(); });
  pages.oncontextmenu = e => {
    if (!doc) return;
    e.preventDefault(); e.stopPropagation();
    const t = choisi(), m = t.replace(/\s+/g, ' ').trim(), s = getSelection(), r = m && s ? s.getRangeAt(0).cloneRange() : null;
    menu(e.clientX, e.clientY, [
      ['Copier', () => void copier(tout ? null : t), { k: 'Ctrl + C', off: !tout && !m }],
      ['Tout sélectionner', toutPrendre, { k: 'Ctrl + A' }], '-',
      [m && m.length <= 60 ? `Rechercher « ${m.length > 24 ? m.slice(0, 24) + '…' : m} »` : 'Rechercher…', () => chercher(m), { k: 'Ctrl + F' }],
      ['Imprimer…', () => prn.click(), { k: 'Ctrl + P' }]
    ]);
    // WebKit perd la sélection quand le menu prend le clavier.
    if (r && s?.isCollapsed) { s.removeAllRanges(); s.addRange(r); }
  };

  // ---------------------------------------------------------------- Recherche
  let hits: Hit[] = [], cur: Hit | null = null, tour = 0, qt = 0, cherche = false;
  /** Rang de la première occurrence de chaque page. */
  let rangs = new Map<number, number>();
  /** Surligne les occurrences d'une page, en pourcentages : rien à refaire après un zoom. */
  const marquer = (f: Feuille) => {
    const i0 = rangs.get(f.n), x = textes.get(f.n);
    if (i0 === undefined || !f.divs || !x) { if (f.hl.firstChild) f.hl.replaceChildren(); return; }
    const cadre = f.el.getBoundingClientRect(), l = f.divs.map(d => d.textContent!.length), out: HTMLElement[] = [], r = document.createRange();
    if (!cadre.width) return;
    for (let i = i0; i < hits.length && hits[i].n === f.n; i++) for (const [k, a, b] of morceaux(x, l, hits[i].a, hits[i].b)) {
      const t = f.divs[k].firstChild; if (!t) continue;
      r.setStart(t, a); r.setEnd(t, b);
      for (const c of r.getClientRects()) {
        const m = h('i', hits[i] === cur ? 'on' : '');
        m.style.cssText = `left:${(c.left - cadre.left) / cadre.width * 100}%;top:${(c.top - cadre.top) / cadre.height * 100}%;width:${c.width / cadre.width * 100}%;height:${c.height / cadre.height * 100}%`;
        out.push(m);
      }
    }
    f.hl.replaceChildren(...out);
  };
  const compte = () => {
    const vide = doc && !cherche && textes.size >= doc.numPages && [...textes.values()].every(x => !x.t.trim());
    nn.textContent = !q.value.trim() ? '' : hits.length ? `${cur ? hits.indexOf(cur) + 1 : '–'}/${hits.length}${cherche ? '…' : ''}` : cherche ? 'Recherche…' : vide ? 'Pages en image, sans texte' : 'Aucun résultat';
    sbar.querySelectorAll<HTMLButtonElement>('[data-f=prev],[data-f=next]').forEach(b => { b.disabled = !hits.length; });
  };
  const montrer = async (x: Hit) => {
    cur = x; compte();
    const f = feuilles[x.n - 1]; if (!f) return;
    await couche(f); if (cur !== x) return;
    visibles.forEach(marquer); marquer(f);
    const m = f.hl.querySelector<HTMLElement>('.on');
    const y = f.el.offsetTop + (m ? m.offsetTop : 0), gx = f.el.offsetLeft + (m ? m.offsetLeft : 0), H = pages.clientHeight, L = pages.clientWidth;
    if (y < pages.scrollTop + 20 || y + (m?.offsetHeight ?? 0) > pages.scrollTop + H - 20) pages.scrollTop = y - H / 3;
    if (gx < pages.scrollLeft || gx + (m?.offsetWidth ?? 0) > pages.scrollLeft + L) pages.scrollLeft = gx - L / 3;
  };
  /** Cherche à partir de la page affichée, puis revient au début ; les résultats arrivent au fur et à mesure. */
  const lancer = async () => {
    const d = doc, t = ++tour, re = motif(q.value), n0 = cur?.n ?? courante()?.n ?? 1, parPage: Hit[][] = [];
    hits = []; rangs = new Map(); cur = null; cherche = !!re && !!d;
    const maj = () => {
      hits = parPage.flat(); rangs = new Map();
      hits.forEach((x, i) => { if (!rangs.has(x.n)) rangs.set(x.n, i); });
      compte(); visibles.forEach(marquer);
    };
    if (!d || !re) { maj(); return; }
    compte();
    let der = performance.now();
    for (let i = 0; i < d.numPages; i++) {
      const n = (n0 - 1 + i) % d.numPages + 1, x = await texteDe(d, n);
      if (t !== tour || d !== doc) return;
      const l = trouver(n, x.t, x.p, re);
      if (l.length) parPage[n] = l;
      const premier = l.length && !cur;
      if (premier) cur = l[0];
      if (premier || performance.now() - der > 150) {
        maj(); if (premier) void montrer(l[0]);
        // Laisse l'écran se mettre à jour, même quand tous les textes sont déjà lus.
        await new Promise(r => setTimeout(r)); if (t !== tour) return;
        der = performance.now();
      }
    }
    cherche = false; maj();
  };
  const pas = (arriere = false) => {
    if (sbar.hidden) { chercher(); return; }
    if (qt) { clearTimeout(qt); qt = 0; void lancer(); return; }
    if (hits.length) void montrer(hits[((cur ? hits.indexOf(cur) : arriere ? 0 : -1) + (arriere ? -1 : 1) + hits.length) % hits.length]);
  };
  const chercher = (mot = choisi().replace(/\s+/g, ' ').trim()) => {
    if (!doc) return;
    sbar.hidden = false; cur = null;
    if (mot && mot.length < 200) q.value = mot;
    q.focus(); q.select(); void lancer();
  };
  const fermer = (rendre = true) => {
    if (sbar.hidden) return;
    sbar.hidden = true; clearTimeout(qt); qt = 0; tour++;
    hits = []; rangs = new Map(); cur = null; cherche = false; visibles.forEach(marquer);
    if (rendre) pages.focus({ preventScroll: true });
  };
  loupe.onclick = () => chercher();
  q.oninput = () => { clearTimeout(qt); qt = window.setTimeout(() => { qt = 0; void lancer(); }, 150); };
  sbar.onclick = e => {
    const f = (e.target as Element).closest<HTMLElement>('[data-f]')?.dataset.f;
    if (f === 'close') fermer(); else if (f) pas(f === 'prev');
  };
  sbar.onkeydown = e => {
    const k = e.key.toLowerCase(), c = (e.ctrlKey || e.metaKey) && !e.altKey;
    if (k === 'escape') fermer();
    else if (k === 'f3' || (c && k === 'g') || (k === 'enter' && e.target === q)) pas(e.shiftKey);
    else if (c && k === 'f') q.select();
    else if (c && k === 'p') prn.click();
    else return;
    e.preventDefault(); e.stopPropagation();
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
    if (z === 'fit') { fit = true; void layout(); } else zoomer(z === '+' ? 1.2 : 1 / 1.2);
  });
  const zoomer = (f: number) => { if (doc) void scale().then(s => { zoom = Math.min(4, Math.max(.25, s * f)); fit = false; void layout(); }); };
  // Ctrl + molette ou pincement : un seul nouveau dessin quand le geste s'arrête.
  let geste = 1, gt = 0;
  pages.addEventListener('wheel', e => {
    if (!e.ctrlKey || !doc) return;
    e.preventDefault(); geste *= Math.exp(-e.deltaY * .002);
    clearTimeout(gt); gt = window.setTimeout(() => { const g = geste; geste = 1; zoomer(g); }, 90);
  }, { passive: false });
  const ouvrir = async () => {
    const p = await choisir(w.el, { titre: 'Ouvrir un PDF', depart: Array.isArray(w.arg) ? (w.arg as Path).slice(0, -1) : fs().special.documents, filtre: e => /\.pdf$/i.test(e.name), accept: 'application/pdf,.pdf' });
    if (p) lire(p);
  };
  w.body.addEventListener('click', e => { if ((e.target as Element).closest('[data-open]')) void ouvrir(); });
  w.onkey = e => {
    const k = e.key.toLowerCase(), c = e.ctrlKey || e.metaKey;
    if (e.altKey) return;
    if (c && k === 'o') void ouvrir();
    else if (!doc) return;
    else if (c && k === 'p') prn.click();
    else if (c && k === 'f') chercher();
    else if (k === 'f3' || (c && k === 'g')) pas(e.shiftKey);
    else if (k === 'escape' && (tout || !sbar.hidden)) { if (tout) toutLacher(); else fermer(); }
    else if (c && k === 'a') toutPrendre();
    else if (c && k === 'c' && tout) void copier(null);
    else if (e.shiftKey && k.startsWith('arrow')) return;
    else if (k === '+' || k === '=') zoomer(1.2);
    else if (k === '-') zoomer(1 / 1.2);
    else if (k === '0' || e.code === 'Digit0') { fit = true; void layout(); }
    else if (k === 'home') pages.scrollTop = 0;
    else if (k === 'end') pages.scrollTop = pages.scrollHeight;
    else if (k === 'pagedown' || (k === ' ' && !e.shiftKey && !(e.target as Element).closest('button'))) pages.scrollBy({ top: pages.clientHeight * .9, behavior: 'smooth' });
    else if (k === 'pageup') pages.scrollBy({ top: -pages.clientHeight * .9, behavior: 'smooth' });
    else if (k === 'arrowdown') pages.scrollBy({ top: 60 });
    else if (k === 'arrowup') pages.scrollBy({ top: -60 });
    else return;
    e.preventDefault();
  };
  w.body.addEventListener('change', async e => {
    const f = (e.target as HTMLInputElement).files?.[0]; if (f) load(new Uint8Array(await f.arrayBuffer()), f.name);
  });
  let rt = 0;
  w.onresize = () => { if (fit) { clearTimeout(rt); rt = window.setTimeout(layout, 200); } };
  w.onclose = () => { io.disconnect(); finSelection(); tour++; gen++; doc = null; void task?.destroy(); };

  const lire = (p: Path) => {
    w.arg = p;
    fs().readBytes(p).then(b => load(b, p.at(-1)!), () => { pages.innerHTML = `<p class="msg">Impossible de lire « ${esc(p.at(-1))} ».</p>`; });
  };
  if (Array.isArray(arg)) lire(arg as Path);
}
