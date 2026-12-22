import './paint.css';
import { $, $$ } from '../../core/dom';
import { fs, freeName, FsError, showPath } from '../../fs';
import type { Win } from '../../wm/wm';
import { ask } from '../../wm/dialog';
import { toast } from '../../shell/toast';

const COL = ['#1b1d21', '#ffffff', '#e63946', '#f4a261', '#e9c46a', '#2a9d8f', '#3d8bfd', '#9b5de5', '#8d5524'];

/** Dessin à main levée : palette, taille, gomme, enregistrement en PNG dans Images. */
export function initPaint(w: Win): void {
  w.body.innerHTML = `<div class="pt"><div class="fbar"><div class="sw">${COL.map((c, i) => `<button data-c="${c}" style="background:${c}" class="${i ? '' : 'on'}" aria-label="Couleur ${c}"></button>`).join('')}</div><label>Taille <input type="range" min="1" max="40" value="6" aria-label="Taille du pinceau"></label><button data-a="er">Gomme</button><button data-a="clr">Tout effacer</button><span class="sp"></span><button data-a="save" class="pri">Enregistrer</button></div><div class="cv"><canvas></canvas></div></div>`;
  const cv = $<HTMLCanvasElement>('canvas', w.body), box = $('.cv', w.body), ctx = cv.getContext('2d')!, rng = $<HTMLInputElement>('input', w.body), erB = $('[data-a=er]', w.body);
  let col = COL[0], er = false, down = false, lx = 0, ly = 0, cw = 0, chh = 0;
  // La toile ne fait que grandir : réduire la fenêtre ne perd pas le dessin.
  const size = () => {
    const dpr = devicePixelRatio || 1, nw = Math.max(1, box.clientWidth), nh = Math.max(1, box.clientHeight);
    if (nw <= cw && nh <= chh) return;
    const t = document.createElement('canvas'); t.width = cv.width; t.height = cv.height; t.getContext('2d')!.drawImage(cv, 0, 0);
    cw = Math.max(nw, cw); chh = Math.max(nh, chh);
    cv.width = cw * dpr; cv.height = chh * dpr; ctx.setTransform(dpr, 0, 0, dpr, 0, 0);
    ctx.fillStyle = '#fff'; ctx.fillRect(0, 0, cw, chh); ctx.drawImage(t, 0, 0, t.width / dpr, t.height / dpr);
    cv.style.width = cw + 'px'; cv.style.height = chh + 'px';
  };
  box.style.overflow = 'hidden';
  const paintRO = new ResizeObserver(size); paintRO.observe(box); w.onclose = () => paintRO.disconnect();
  const pos = (e: PointerEvent): [number, number] => { const r = cv.getBoundingClientRect(); return [e.clientX - r.left, e.clientY - r.top]; };
  const line = (x: number, y: number) => {
    ctx.strokeStyle = er ? '#fff' : col; ctx.lineWidth = +rng.value * (er ? 2.5 : 1); ctx.lineCap = ctx.lineJoin = 'round';
    ctx.beginPath(); ctx.moveTo(lx, ly); ctx.lineTo(x, y); ctx.stroke(); lx = x; ly = y;
  };
  cv.onpointerdown = e => { down = true; cv.setPointerCapture(e.pointerId); [lx, ly] = pos(e); line(lx + .01, ly); };
  cv.onpointermove = e => { if (down) { const [x, y] = pos(e); line(x, y); } };
  cv.onpointerup = cv.onpointercancel = () => { down = false; };
  $('.sw', w.body).onclick = e => {
    const b = (e.target as Element).closest<HTMLElement>('[data-c]'); if (!b) return;
    col = b.dataset.c!; er = false; erB.classList.remove('on');
    $$('.sw button', w.body).forEach(x => x.classList.toggle('on', x === b));
  };
  $('.fbar', w.body).addEventListener('click', async e => {
    const a = (e.target as Element).closest<HTMLElement>('[data-a]')?.dataset.a;
    if (a === 'er') { er = !er; erB.classList.toggle('on', er); }
    if (a === 'clr') ask(w.el, 'Effacer tout le dessin ?', null, () => { ctx.fillStyle = '#fff'; ctx.fillRect(0, 0, cw, chh); });
    if (a === 'save') {
      const pics = fs().special.pictures;
      ask(w.el, 'Nom du dessin', await freeName(pics, 'Dessin', '.png'), async v => {
        if (!/\.png$/i.test(v)) v += '.png';
        if (!(await fs().stat(pics))) await fs().mkdir(pics).catch(() => { /* déjà là */ });
        const taken = await fs().stat([...pics, v]);
        const n = taken ? await freeName(pics, v.replace(/\.png$/i, ''), '.png') : v;
        const t = document.createElement('canvas'); t.width = box.clientWidth; t.height = box.clientHeight;
        t.getContext('2d')!.drawImage(cv, 0, 0, cw * (devicePixelRatio || 1), chh * (devicePixelRatio || 1), 0, 0, cw, chh);
        try {
          await fs().writeImage([...pics, n], t.toDataURL('image/png'));
          toast('Dessin enregistré', showPath([...pics, n]));
        } catch (e) {
          if (e instanceof FsError && e.code === 'full') toast('Dessin gardé pour cette session', 'Le stockage du navigateur est plein.');
          else toast('Enregistrement impossible', (e as Error).message);
        }
      });
    }
  });
  size();
}
