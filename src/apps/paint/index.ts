import './paint.css';
import { $, $$, esc } from '../../core/dom';
import { fs, freeName, FsError, showPath, type Path } from '../../fs';
import { addRecent } from '../../fs/recent';
import { close, type Win } from '../../wm/wm';
import { ask } from '../../wm/dialog';
import { toast } from '../../shell/toast';
import { printNode } from '../../system/print';
import { constrain, fill, hexRgb, type Pt, type Shape } from './outils';

const COL = ['#1b1d21', '#ffffff', '#e63946', '#f4a261', '#e9c46a', '#2a9d8f', '#3d8bfd', '#9b5de5', '#8d5524'];
type Tool = 'pen' | 'er' | 'fill' | Shape;
const I = (d: string) => `<svg viewBox="0 0 24 24" aria-hidden="true">${d}</svg>`;
const TOOLS: [Tool, string, string][] = [
  ['pen', 'Pinceau', '<path d="M4 20l1-4L16.5 4.5a2 2 0 0 1 3 3L8 19z"/>'], ['er', 'Gomme', '<path d="M8 20h12M5 15l8-9a2 2 0 0 1 3 0l3 3a2 2 0 0 1 0 3l-7 8H9z"/>'],
  ['fill', 'Remplir une zone', '<path d="M5 12l7-7 7 7-7 7zM9 5l3 3M20.5 16s1.5 2 1.5 3a1.5 1.5 0 0 1-3 0c0-1 1.5-3 1.5-3z"/>'], ['line', 'Trait', '<path d="M5 19L19 5"/>'],
  ['arrow', 'Flèche', '<path d="M5 19L19 5M10 5h9v9"/>'], ['rect', 'Rectangle', '<rect x="4" y="6" width="16" height="12"/>'], ['oval', 'Ellipse', '<ellipse cx="12" cy="12" rx="8.5" ry="6"/>']
];
/** Mémoire donnée à l'annulation, en pixels (4 octets chacun). */
const HISTORY = 40e6;
const MAX_IMG = 40e6;

/** Dessin : pinceau, formes, remplissage, annulation, ouverture d'une image, enregistrement en PNG dans Images. */
export function initPaint(w: Win, arg?: unknown): void {
  w.body.innerHTML = `<div class="pt"><div class="fbar"><button data-a="open">Ouvrir…</button><button data-a="save" class="pri">Enregistrer</button><button data-a="print">Imprimer</button><button data-a="undo" title="Annuler (Ctrl + Z)" aria-label="Annuler" disabled>${I('<path d="M9 7L4 12l5 5M4 12h10a5 5 0 0 1 0 10h-2"/>')}</button><button data-a="redo" title="Rétablir (Ctrl + Y)" aria-label="Rétablir" disabled>${I('<path d="M15 7l5 5-5 5M20 12H10a5 5 0 0 0 0 10h2"/>')}</button><span class="sp"></span><button data-a="clr">Tout effacer</button></div>
<div class="fbar"><div class="tools" role="group" aria-label="Outils">${TOOLS.map(([t, n, g]) => `<button data-t="${t}" title="${n}" aria-label="${n}" aria-pressed="${t === 'pen'}" class="${t === 'pen' ? 'on' : ''}">${I(g)}</button>`).join('')}</div><label class="full" hidden><input type="checkbox"> Plein</label><div class="sw">${COL.map((c, i) => `<button data-c="${c}" style="background:${c}" class="${i ? '' : 'on'}" aria-label="Couleur ${c}"></button>`).join('')}<input type="color" value="#1b1d21" title="Autre couleur" aria-label="Autre couleur"></div><label>Taille <input type="range" min="1" max="40" value="6" aria-label="Taille du trait"></label></div><div class="cv"><canvas></canvas></div></div>`;
  const cv = $<HTMLCanvasElement>('canvas', w.body), box = $('.cv', w.body), ctx = cv.getContext('2d', { willReadFrequently: true })!;
  const rng = $<HTMLInputElement>('input[type=range]', w.body), other = $<HTMLInputElement>('input[type=color]', w.body), full = $('.full', w.body), solid = $<HTMLInputElement>('input', full);
  const btn = (a: string) => $<HTMLButtonElement>(`[data-a=${a}]`, w.body);
  let col = COL[0], tool: Tool = 'pen', image = false, name = '', dirty = false;
  const title = () => w.title(`${dirty ? '• ' : ''}${name || 'Dessin'}${name ? ' – Dessin' : ''}`);

  // ---------------------------------------------------------------- Toile
  const copy = (): HTMLCanvasElement => { const t = document.createElement('canvas'); t.width = cv.width; t.height = cv.height; t.getContext('2d')!.drawImage(cv, 0, 0); return t; };
  const white = () => { ctx.fillStyle = '#fff'; ctx.fillRect(0, 0, cv.width, cv.height); };
  /** Toile libre : elle ne fait que grandir avec la fenêtre, réduire ne perd pas le dessin. Image ouverte : taille fixe. */
  const size = () => {
    if (image) return;
    const dpr = devicePixelRatio || 1, nw = Math.max(1, Math.round(box.clientWidth * dpr)), nh = Math.max(1, Math.round(box.clientHeight * dpr));
    if (cv.style.width && nw <= cv.width && nh <= cv.height) return;
    const t = cv.style.width ? copy() : null;
    cv.width = Math.max(nw, t?.width ?? 0); cv.height = Math.max(nh, t?.height ?? 0);
    white(); if (t) ctx.drawImage(t, 0, 0);
    cv.style.width = cv.width / dpr + 'px'; cv.style.height = cv.height / dpr + 'px';
  };
  const paintRO = new ResizeObserver(size); paintRO.observe(box); w.onclose = () => paintRO.disconnect();

  // ---------------------------------------------------------------- Annuler, rétablir
  let past: HTMLCanvasElement[] = [], next: HTMLCanvasElement[] = [];
  const buttons = () => { btn('undo').disabled = !past.length; btn('redo').disabled = !next.length; };
  const remember = (before: HTMLCanvasElement) => {
    past.push(before); next = [];
    let px = past.reduce((s, c) => s + c.width * c.height, 0);
    while (px > HISTORY && past.length > 3) { const c = past.shift()!; px -= c.width * c.height; }
    dirty = true; buttons(); title();
  };
  const back = (from: HTMLCanvasElement[], to: HTMLCanvasElement[]) => {
    const c = from.pop(); if (!c || down) return;
    to.push(copy()); white(); ctx.drawImage(c, 0, 0);
    dirty = true; buttons(); title();
  };
  const undo = () => back(past, next), redo = () => back(next, past);

  // ---------------------------------------------------------------- Outils
  let down = false, a: Pt = { x: 0, y: 0 }, last: Pt = a, before: HTMLCanvasElement | null = null;
  const scale = () => cv.width / (cv.getBoundingClientRect().width || 1);
  const pos = (e: PointerEvent): Pt => { const r = cv.getBoundingClientRect(), k = scale(); return { x: (e.clientX - r.left) * k, y: (e.clientY - r.top) * k }; };
  const style = () => { ctx.strokeStyle = ctx.fillStyle = tool === 'er' ? '#fff' : col; ctx.lineWidth = +rng.value * (tool === 'er' ? 2.5 : 1) * scale(); ctx.lineCap = ctx.lineJoin = 'round'; };
  const free = (p: Pt) => { style(); ctx.beginPath(); ctx.moveTo(last.x, last.y); ctx.lineTo(p.x, p.y); ctx.stroke(); last = p; };
  const shape = (b: Pt) => {
    ctx.drawImage(before!, 0, 0); style(); ctx.beginPath();
    const x = Math.min(a.x, b.x), y = Math.min(a.y, b.y), dx = Math.abs(b.x - a.x), dy = Math.abs(b.y - a.y);
    if (tool === 'rect') { ctx.lineJoin = 'miter'; ctx.rect(x, y, dx, dy); }
    else if (tool === 'oval') ctx.ellipse(x + dx / 2, y + dy / 2, dx / 2, dy / 2, 0, 0, 7);
    else {
      ctx.moveTo(a.x, a.y); ctx.lineTo(b.x, b.y);
      if (tool === 'arrow' && dx + dy) {
        const t = Math.atan2(b.y - a.y, b.x - a.x), l = Math.max(12 * scale(), ctx.lineWidth * 3);
        for (const s of [-.5, .5]) { ctx.moveTo(b.x, b.y); ctx.lineTo(b.x - Math.cos(t + s) * l, b.y - Math.sin(t + s) * l); }
      }
    }
    if ((tool === 'rect' || tool === 'oval') && solid.checked) ctx.fill();
    ctx.stroke();
  };
  cv.onpointerdown = e => {
    if (e.button || down) return;
    before = copy(); a = last = pos(e);
    if (tool === 'fill') {
      const im = ctx.getImageData(0, 0, cv.width, cv.height);
      if (fill(im, a.x, a.y, hexRgb(col))) { ctx.putImageData(im, 0, 0); remember(before); }
      return;
    }
    down = true; cv.setPointerCapture(e.pointerId);
    if (tool === 'pen' || tool === 'er') free({ x: a.x + .01, y: a.y });
  };
  cv.onpointermove = e => {
    if (!down) return;
    if (tool === 'pen' || tool === 'er') { for (const c of e.getCoalescedEvents?.() ?? []) free(pos(c)); free(pos(e)); return; }
    const p = pos(e); last = e.shiftKey ? constrain(a, p, tool as Shape) : p; shape(last);
  };
  cv.onpointerup = cv.onpointercancel = () => {
    if (!down) return;
    down = false;
    if (tool === 'pen' || tool === 'er' || last !== a) remember(before!);
    before = null;
  };
  const pickTool = (t: Tool) => {
    tool = t; full.hidden = t !== 'rect' && t !== 'oval';
    $$('[data-t]', w.body).forEach(b => { const o = b.dataset.t === t; b.classList.toggle('on', o); b.setAttribute('aria-pressed', String(o)); });
  };
  const pickCol = (c: string) => {
    col = other.value = c; if (tool === 'er') pickTool('pen');
    $$('.sw button', w.body).forEach(x => x.classList.toggle('on', x.dataset.c === c));
  };
  $('.tools', w.body).onclick = e => { const t = (e.target as Element).closest<HTMLElement>('[data-t]')?.dataset.t; if (t) pickTool(t as Tool); };
  $('.sw', w.body).onclick = e => { const c = (e.target as Element).closest<HTMLElement>('[data-c]')?.dataset.c; if (c) pickCol(c); };
  other.oninput = () => pickCol(other.value);

  // ---------------------------------------------------------------- Images : ouvrir, enregistrer, imprimer
  const show = async (url: string, n: string) => {
    const im = new Image(); im.src = url;
    try { await im.decode(); } catch { toast('Image illisible', n, 'error'); return; }
    const iw = im.naturalWidth || 800, ih = im.naturalHeight || 600;
    if (iw * ih > MAX_IMG) { toast('Image trop grande', `${iw} × ${ih} points : Dessin s’arrête à 40 millions.`, 'error'); return; }
    image = true; cv.width = iw; cv.height = ih; cv.style.width = cv.style.height = '';
    box.classList.add('img'); white(); ctx.drawImage(im, 0, 0, iw, ih);
    past = []; next = []; dirty = false; name = n; buttons(); title();
  };
  const load = (p: Path) => fs().readImage(p).then(u => show(u, p.at(-1)!), e => toast('Lecture impossible', (e as Error).message, 'error'));
  /** Avant de remplacer le dessin en cours. */
  const sure = (f: () => void) => { if (dirty) ask(w.el, 'Abandonner le dessin en cours ?', null, f); else f(); };
  const choose = async () => {
    const pics = fs().special.pictures, l = (await fs().list(pics).catch(() => [])).filter(x => x.image);
    const d = document.createElement('div');
    d.className = 'pdlg'; d.setAttribute('role', 'dialog'); d.setAttribute('aria-label', 'Ouvrir une image');
    d.innerHTML = `<div class="pbox"><b>Ouvrir une image</b><div class="plist">${l.map((x, i) => `<button data-i="${i}">${esc(x.name)}</button>`).join('') || '<p>Aucune image dans le dossier Images.</p>'}</div><div class="pend"><label class="ghost" tabindex="0">Autre image…<input type="file" accept="image/*" hidden></label><button class="ghost" data-x>Annuler</button></div></div>`;
    w.el.append(d);
    const shut = () => { d.remove(); };
    d.onclick = e => {
      const t = e.target as HTMLElement, i = t.closest<HTMLElement>('[data-i]')?.dataset.i;
      if (t === d || t.closest('[data-x]')) shut();
      if (i) { shut(); const p = [...pics, l[+i].name]; sure(() => { w.arg = p; void load(p); }); }
    };
    d.onkeydown = e => { if (e.key === 'Escape') { e.stopPropagation(); shut(); } if (e.key === 'Enter' && (e.target as Element).matches('label')) $('input', d).click(); };
    $<HTMLInputElement>('input', d).onchange = e => {
      const f = (e.target as HTMLInputElement).files?.[0]; shut(); if (!f) return;
      sure(() => { const u = URL.createObjectURL(f); w.arg = undefined; void show(u, f.name).finally(() => URL.revokeObjectURL(u)); });
    };
    $<HTMLElement>('.plist button,[data-x]', d).focus();
  };
  /** Ce qui s'enregistre : l'image entière, ou la partie visible de la toile libre. */
  const output = (): HTMLCanvasElement => {
    if (image) return cv;
    const k = scale(), t = document.createElement('canvas');
    t.width = Math.min(cv.width, Math.round(box.clientWidth * k)); t.height = Math.min(cv.height, Math.round(box.clientHeight * k));
    t.getContext('2d')!.drawImage(cv, 0, 0);
    return t;
  };
  const save = async () => {
    const pics = fs().special.pictures, base = name ? name.replace(/\.\w+$/, '').replace(/ \(modifié\)$/, '') + ' (modifié)' : 'Dessin';
    ask(w.el, 'Nom du dessin', await freeName(pics, base, '.png'), async v => {
      if (!/\.png$/i.test(v)) v += '.png';
      if (!(await fs().stat(pics))) await fs().mkdir(pics).catch(() => { /* déjà là */ });
      const n = await fs().stat([...pics, v]) ? await freeName(pics, v.replace(/\.png$/i, ''), '.png') : v, p = [...pics, n];
      try {
        await fs().writeImage(p, output().toDataURL('image/png'));
        dirty = false; name = n; title(); addRecent(p);
        toast('Dessin enregistré', showPath(p));
      } catch (e) {
        if (e instanceof FsError && e.code === 'full') toast('Dessin gardé pour cette session', 'Le stockage du navigateur est plein.');
        else toast('Enregistrement impossible', (e as Error).message);
      }
    });
  };
  const print = () => {
    const o = output(), d = document.createElement('div'), im = new Image();
    d.className = 'une'; im.src = o.toDataURL('image/png'); d.append(im);
    printNode(d, `margin:10mm;size:${o.width > o.height ? 'landscape' : 'portrait'}`).catch(e => toast('Impression impossible', String(e), 'error'));
  };
  $('.fbar', w.body).onclick = e => {
    const x = (e.target as Element).closest<HTMLElement>('[data-a]')?.dataset.a;
    if (x === 'undo') undo(); if (x === 'redo') redo(); if (x === 'open') void choose(); if (x === 'save') void save(); if (x === 'print') print();
    if (x === 'clr') { const b = copy(); white(); remember(b); }
  };
  w.onkey = e => {
    if (!(e.ctrlKey || e.metaKey) || e.altKey || w.el.querySelector('.dlg,.pdlg')) return;
    const k = e.key.toLowerCase(), f = k === 'z' ? (e.shiftKey ? redo : undo) : k === 'y' ? redo : k === 's' ? () => void save() : k === 'o' ? () => void choose() : k === 'p' ? print : null;
    if (f) { e.preventDefault(); f(); }
  };
  w.canClose = () => {
    if (!dirty) return true;
    ask(w.el, 'Fermer sans enregistrer le dessin ?', null, () => { dirty = false; close(w); });
    return false;
  };
  size(); title();
  if (Array.isArray(arg)) void load(arg as Path);
}
