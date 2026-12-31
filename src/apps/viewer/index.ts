import './viewer.css';
import { $ } from '../../core/dom';
import { fs, onSystem, isImageName, type Path } from '../../fs';
import { addRecent } from '../../fs/recent';
import { openApp, type Win } from '../../wm/wm';
import { printNode } from '../../system/print';
import { toast } from '../../shell/toast';
import { menu } from '../../shell/contextmenu';
import { confirmRemove } from '../remove';
import { proprietes } from '../proprietes';
import { mettreEnFond } from '../monFond';
import { on } from '../../core/bus';
import { choisir } from '../choisir';
import { recadrer } from './recadrer';

const I = (d: string) => `<svg viewBox="0 0 24 24" aria-hidden="true">${d}</svg>`;
const MAX = 16;

/** Visionneuse : zoom (molette, pincement), déplacement, rotation, images voisines du dossier, impression, modification dans Dessin. */
export function initViewer(w: Win, path?: unknown): void {
  let p = Array.isArray(path) ? path as Path : null, voisines: Path[] = [], token = 0;
  w.body.innerHTML = `<div class="vwx"><div class="fbar"><button data-a="open">Ouvrir…</button><button data-a="edit" disabled>Modifier dans Dessin</button><button data-a="crop" disabled>Recadrer</button><button data-a="print" disabled>Imprimer</button><span class="sp"></span><span class="vwi"></span>
<button class="ib" data-a="moins" title="Réduire (−)" aria-label="Réduire">${I('<path d="M5 12h14"/>')}</button><button class="vwz" data-a="un" title="Ajuster à la fenêtre ou taille réelle (0, 1)">100 %</button><button class="ib" data-a="plus" title="Agrandir (+)" aria-label="Agrandir">${I('<path d="M5 12h14M12 5v14"/>')}</button><button class="ib" data-a="tour" title="Tourner (R)" aria-label="Tourner">${I('<path d="M19 12a7 7 0 1 1-2.3-5.2M19 3v5h-5"/>')}</button></div>
<div class="vw"><img alt="" draggable="false"><button class="vwf g" data-a="prec" aria-label="Image précédente" hidden>${I('<path d="M14.5 6l-6 6 6 6"/>')}</button><button class="vwf d" data-a="suiv" aria-label="Image suivante" hidden>${I('<path d="M9.5 6l6 6-6 6"/>')}</button></div></div>`;
  const im = $<HTMLImageElement>('img', w.body), vw = $('.vw', w.body), info = $('.vwi', w.body), pc = $('.vwz', w.body);
  /** Zoom (null : ajusté à la fenêtre), décalage depuis le centre, quarts de tour. */
  let z: number | null = null, x = 0, y = 0, q = 0, img = 0;
  const ajuste = () => { const c = q % 2, iw = c ? im.naturalHeight : im.naturalWidth, ih = c ? im.naturalWidth : im.naturalHeight; return Math.min(1, (vw.clientWidth - 20) / (iw || 1), (vw.clientHeight - 20) / (ih || 1)); };
  const k = () => z ?? Math.max(.01, ajuste());
  const dessiner = () => {
    img = 0; if (!im.naturalWidth) return;
    const s = k(), c = q % 2, lw = (c ? im.naturalHeight : im.naturalWidth) * s, lh = (c ? im.naturalWidth : im.naturalHeight) * s;
    // L'image ne se perd pas hors du cadre.
    const mx = Math.max(0, (lw - vw.clientWidth) / 2 + 10), my = Math.max(0, (lh - vw.clientHeight) / 2 + 10);
    x = Math.max(-mx, Math.min(mx, x)); y = Math.max(-my, Math.min(my, y));
    im.style.width = im.naturalWidth + 'px';
    im.style.transform = `translate(-50%,-50%) translate(${x}px,${y}px) rotate(${q * 90}deg) scale(${s})`;
    im.classList.toggle('net', s >= 3); vw.classList.toggle('prise', mx > 10 || my > 10);
    pc.textContent = Math.round(s * 100) + ' %';
  };
  const bientot = () => { if (!img) img = requestAnimationFrame(dessiner); };
  /** Zoome en gardant sous la souris le même point de l'image. */
  const zoomer = (f: number, cx = 0, cy = 0) => { const a = k(), b = Math.max(Math.min(.05, ajuste()), Math.min(MAX, a * f)); x = cx - (cx - x) * b / a; y = cy - (cy - y) * b / a; z = b; bientot(); };
  const centre = (e: MouseEvent): [number, number] => { const r = vw.getBoundingClientRect(); return [e.clientX - r.left - r.width / 2, e.clientY - r.top - r.height / 2]; };
  const bascule = (e?: MouseEvent) => { if (z === null && ajuste() < 1) { const [cx, cy] = e ? centre(e) : [0, 0]; zoomer(1 / k(), cx, cy); } else if (z === null) zoomer(2, ...(e ? centre(e) : [0, 0] as [number, number])); else { z = null; x = y = 0; bientot(); } };

  im.onload = () => {
    z = null; x = y = q = 0; im.hidden = false; dessiner();
    w.body.querySelectorAll<HTMLButtonElement>('.fbar button').forEach(b => { b.disabled = false; });
    const i = p ? voisines.findIndex(v => v.at(-1) === p!.at(-1)) : -1;
    info.textContent = `${im.naturalWidth} × ${im.naturalHeight}${voisines.length > 1 && i >= 0 ? ` · ${i + 1} sur ${voisines.length}` : ''}`;
  };
  im.onerror = () => { if (im.src) info.textContent = 'Image illisible'; };
  const show = async (n: Path) => {
    const t = ++token; p = n; w.arg = n;
    w.title(`${n.at(-1)} – Visionneuse`); im.alt = n.at(-1)!;
    try { const u = await fs().readImage(n); if (t === token && /^(data:image\/|blob:|https?:)/.test(u)) { im.src = u; addRecent(n); } }
    catch (e) { if (t === token) { info.textContent = 'Image illisible'; im.hidden = true; toast('Lecture impossible', `${n.at(-1)} : ${(e as Error).message}`, 'error'); } }
  };
  /** Images du même dossier, pour passer de l'une à l'autre. */
  const lister = async () => {
    if (!p) return;
    const d = p.slice(0, -1);
    voisines = (await fs().list(d).catch(() => [])).filter(e => e.image).map(e => [...d, e.name]).sort((a, b) => a.at(-1)!.localeCompare(b.at(-1)!, 'fr', { numeric: true }));
    w.body.querySelectorAll<HTMLElement>('.vwf').forEach(b => { b.hidden = voisines.length < 2; });
  };
  const aller = (n: number) => {
    if (!p || voisines.length < 2) return;
    const i = voisines.findIndex(v => v.at(-1) === p!.at(-1)); void show(voisines[(Math.max(0, i) + n + voisines.length) % voisines.length]);
  };
  const ouvrir = async () => { const n = await choisir(w.el, { titre: 'Ouvrir une image', depart: (p && !onSystem(p) ? p.slice(0, -1) : null) ?? fs().special.pictures, filtre: e => e.image, accept: 'image/*' }); if (n) { p = n; await lister(); void show(n); } };
  const imprimer = () => {
    const d = document.createElement('div'), i = new Image();
    d.className = 'une'; i.src = im.src; d.append(i);
    printNode(d, `margin:10mm;size:${im.naturalWidth > im.naturalHeight ? 'landscape' : 'portrait'}`).catch(e => toast('Impression impossible', String(e), 'error'));
  };
  const tourner = () => { q = (q + 1) % 4; x = y = 0; bientot(); };
  const rogner = () => { if (p && !$('.rogne', w.body)) { vw.parentElement!.style.position = 'relative'; void recadrer(vw.parentElement!, p, q, n => { if (n) void lister().then(() => show(n)); }); } };
  const act: Record<string, () => void> = { crop: rogner, open: () => void ouvrir(), edit: () => openApp('paint', p), print: imprimer, plus: () => zoomer(1.25), moins: () => zoomer(.8), un: () => bascule(), tour: tourner, prec: () => aller(-1), suiv: () => aller(1) };
  const supprimer = () => { if (p) confirmRemove(w.el, [p], () => {}); };
  w.body.onclick = e => { const a = (e.target as Element).closest<HTMLElement>('[data-a]')?.dataset.a; if (a) act[a](); };
  vw.addEventListener('wheel', e => { e.preventDefault(); if (im.naturalWidth) zoomer(Math.exp(-e.deltaY * (e.ctrlKey ? .01 : .0015)), ...centre(e)); }, { passive: false });
  vw.ondblclick = e => { if (!(e.target as Element).closest('button')) bascule(e); };
  // Déplacement à la main ; deux doigts pour agrandir.
  const pts = new Map<number, PointerEvent>();
  vw.addEventListener('pointerdown', e => { if ((e.target as Element).closest('button') || e.button > 1) return; e.preventDefault(); pts.set(e.pointerId, e); vw.setPointerCapture(e.pointerId); vw.classList.add('tient'); });
  vw.addEventListener('pointermove', e => {
    const a = pts.get(e.pointerId); if (!a) return;
    const autre = [...pts.values()].find(o => o.pointerId !== e.pointerId);
    if (autre) { const d0 = Math.hypot(a.clientX - autre.clientX, a.clientY - autre.clientY), d1 = Math.hypot(e.clientX - autre.clientX, e.clientY - autre.clientY); if (d0) zoomer(d1 / d0, ...centre(e)); }
    else { x += e.clientX - a.clientX; y += e.clientY - a.clientY; bientot(); }
    pts.set(e.pointerId, e);
  });
  const lacher = (e: PointerEvent) => { pts.delete(e.pointerId); if (!pts.size) vw.classList.remove('tient'); };
  vw.addEventListener('pointerup', lacher); vw.addEventListener('pointercancel', lacher);
  vw.oncontextmenu = e => {
    e.preventDefault(); if (!p) return;
    menu(e.clientX, e.clientY, [['Ajuster à la fenêtre', () => { z = null; x = y = 0; bientot(); }, { k: '0' }], ['Taille réelle', () => { z = 1; bientot(); }, { k: '1' }], ['Tourner', tourner, { k: 'R' }], ['Recadrer…', rogner], '-', ['Modifier dans Dessin', act.edit], ['Imprimer', imprimer, { k: 'Ctrl + P' }], ['Utiliser comme fond d’écran', () => void mettreEnFond(p!)], ['Propriétés', () => void proprietes(w.el, [p!])], ['Afficher dans Fichiers', () => openApp('files', p!.slice(0, -1))], '-', ['Supprimer', supprimer, { k: 'Suppr', rouge: true }]]);
  };
  w.onkey = e => {
    if ($('.rogne', w.body)) return;
    const c = e.ctrlKey || e.metaKey, t = e.key;
    if (e.altKey) return;
    const f = c ? (t === 'o' ? act.open : t === 'p' && p ? imprimer : null)
      : t === 'ArrowLeft' || t === 'PageUp' ? act.prec : t === 'ArrowRight' || t === 'PageDown' ? act.suiv : t === '+' || t === '=' ? act.plus : t === '-' ? act.moins
        : t === '0' ? () => { z = null; x = y = 0; bientot(); } : t === '1' ? () => { z = 1; bientot(); } : t.toLowerCase() === 'r' ? tourner : t === 'Delete' ? supprimer : null;
    if (f) { e.preventDefault(); f(); }
  };
  w.onresize = bientot;
  const ro = new ResizeObserver(bientot); ro.observe(vw);
  // Image supprimée ou renommée ailleurs : passe à la voisine.
  const fin = on('fs:changed', async () => {
    if (!p) return;
    const i = voisines.findIndex(v => v.join('/') === p!.join('/')); await lister();
    if (voisines.length && !voisines.some(v => v.at(-1) === p!.at(-1)) && isImageName(p.at(-1)!)) void show(voisines[Math.min(Math.max(0, i), voisines.length - 1)]);
  });
  w.onclose = () => { fin(); ro.disconnect(); };
  w.title((p ? p.at(-1) : 'Image') + ' – Visionneuse');
  im.hidden = true;
  if (p) { const n = p; void lister().then(() => show(n)); } else info.textContent = 'Aucune image';
}
