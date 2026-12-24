/** Recadrer et tourner une image, puis en enregistrer une copie : l'original n'est jamais modifié. */
import { $, h } from '../../core/dom';
import { freeName, fs, type Path } from '../../fs';
import { mimeOf } from '../../fs/types';
import { errText } from '../../system/controls';
import { toast } from '../../shell/toast';
import { centrer, entier, tirer, type Cadre } from './cadre';

const FORMES: [string, number | 'image'][] = [['Libre', 0], ['Comme l’image', 'image'], ['Carré', 1], ['4 : 3', 4 / 3], ['3 : 2', 3 / 2], ['16 : 9', 16 / 9], ['9 : 16', 9 / 16]];

/** Affiche l'outil par-dessus `host` ; `fini` reçoit la copie, ou null si on renonce. */
export async function recadrer(host: HTMLElement, p: Path, quarts: number, fini: (n: Path | null) => void): Promise<void> {
  let src: ImageBitmap;
  try { src = await createImageBitmap(new Blob([(await fs().readBytes(p)) as BlobPart], { type: mimeOf(p.at(-1)!) })); }
  catch (e) { toast('Recadrage impossible', errText(e), 'error'); fini(null); return; }
  const o = h('div', 'rogne', `<div class="rg-z"><canvas></canvas><div class="rg-c" tabindex="0" role="group" aria-label="Partie gardée : flèches pour la déplacer, Maj + flèches pour l’agrandir ou la réduire">${['nw', 'n', 'ne', 'e', 'se', 's', 'sw', 'w'].map(k => `<i data-p="${k}"></i>`).join('')}</div></div>
<div class="fbar"><select aria-label="Forme">${FORMES.map((f, i) => `<option value="${i}">${f[0]}</option>`).join('')}</select><button data-r>Tourner</button><span class="rg-t"></span><button data-non>Annuler</button><button class="pri" data-ok>Enregistrer une copie</button></div>`);
  const cv = $<HTMLCanvasElement>('canvas', o), zone = $('.rg-z', o), boite = $('.rg-c', o), forme = $<HTMLSelectElement>('select', o), t = $('.rg-t', o);
  let q = ((quarts % 4) + 4) % 4, c: Cadre = { x: 0, y: 0, w: 1, h: 1 }, k = 1;
  const ratio = () => { const r = FORMES[+forme.value][1]; return r === 'image' ? cv.width / cv.height : r; };
  const poser = () => {
    k = Math.min((zone.clientWidth - 40) / cv.width, (zone.clientHeight - 40) / cv.height, 1.5) || 1;
    const gx = (zone.clientWidth - cv.width * k) / 2, gy = (zone.clientHeight - cv.height * k) / 2;
    cv.style.cssText = `left:${gx}px;top:${gy}px;width:${cv.width * k}px;height:${cv.height * k}px`;
    boite.style.cssText = `left:${gx + c.x * k}px;top:${gy + c.y * k}px;width:${c.w * k}px;height:${c.h * k}px`;
    const e = entier(c, cv.width, cv.height); t.textContent = `${e.w} × ${e.h}`;
  };
  const tourner = () => {
    const x = cv.getContext('2d')!, v = q % 2;
    cv.width = v ? src.height : src.width; cv.height = v ? src.width : src.height;
    x.translate(cv.width / 2, cv.height / 2); x.rotate(q * Math.PI / 2); x.drawImage(src, -src.width / 2, -src.height / 2);
    c = centrer(cv.width, cv.height, ratio()); poser();
  };
  const ro = new ResizeObserver(poser);
  const fermer = (n: Path | null) => { ro.disconnect(); o.remove(); src.close(); fini(n); };
  host.append(o); ro.observe(zone); tourner(); boite.focus();
  forme.onchange = () => { c = centrer(cv.width, cv.height, ratio()); poser(); };
  boite.onpointerdown = e => {
    e.preventDefault(); e.stopPropagation(); boite.focus(); boite.setPointerCapture(e.pointerId);
    const de = { ...c }, x0 = e.clientX, y0 = e.clientY, quoi = (e.target as HTMLElement).dataset.p ?? 'm';
    boite.onpointermove = m => { c = tirer(de, quoi, (m.clientX - x0) / k, (m.clientY - y0) / k, cv.width, cv.height, ratio()); poser(); };
    boite.onpointerup = boite.onpointercancel = () => { boite.onpointermove = null; };
  };
  o.onkeydown = e => {
    if (e.key === 'Escape') { e.preventDefault(); e.stopPropagation(); fermer(null); return; }
    const d = ({ ArrowLeft: [-1, 0], ArrowRight: [1, 0], ArrowUp: [0, -1], ArrowDown: [0, 1] } as Record<string, number[]>)[e.key];
    if (!e.altKey && !(e.key === 'F11')) e.stopPropagation();
    if (!d || (e.target as Element) !== boite) return;
    e.preventDefault(); const n = Math.max(1, Math.round(8 / k));
    c = tirer(c, e.shiftKey ? 'se' : 'm', d[0] * n, d[1] * n, cv.width, cv.height, ratio()); poser();
  };
  const garder = async () => {
    const r = entier(c, cv.width, cv.height), s = document.createElement('canvas'); s.width = r.w; s.height = r.h;
    s.getContext('2d')!.drawImage(cv, r.x, r.y, r.w, r.h, 0, 0, r.w, r.h);
    const nom = p.at(-1)!, jpg = /\.jpe?g$/i.test(nom), base = nom.replace(/\.[^.]+$/, ''), d = p.slice(0, -1);
    const b = await new Promise<Blob | null>(ok => s.toBlob(ok, jpg ? 'image/jpeg' : 'image/png', .93));
    if (!b) throw new Error('image trop grande');
    const n = [...d, await freeName(d, `${base} - recadrée`, jpg ? '.jpg' : '.png')];
    await fs().writeBytes(n, new Uint8Array(await b.arrayBuffer()));
    toast('Copie enregistrée', n.at(-1), null);
    return n;
  };
  o.onclick = e => {
    const b = (e.target as Element).closest<HTMLButtonElement>('button'); if (!b) return;
    if ('r' in b.dataset) { q = (q + 1) % 4; tourner(); } else if ('non' in b.dataset) fermer(null);
    else if ('ok' in b.dataset) { b.disabled = true; garder().then(fermer, x => { b.disabled = false; toast('Enregistrement impossible', errText(x), 'error'); }); }
  };
}
