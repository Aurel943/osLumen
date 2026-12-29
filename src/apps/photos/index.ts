import './photos.css';
import { $, $$, esc } from '../../core/dom';
import { G } from '../../core/glyphs';
import { on } from '../../core/bus';
import { fs, isAudioName, isImageName, isMediaName, segLabel, showPath, type Path } from '../../fs';
import { DRIVES, openTel } from '../../system/drives';
import { errText } from '../../system/controls';
import { menu, type MenuItem } from '../../shell/contextmenu';
import { toast } from '../../shell/toast';
import { openApp, type Win } from '../../wm/wm';
import { ask } from '../../wm/dialog';
import { thumbKey, thumbOf, watchThumbs } from '../files/vignettes';
import { openFile } from '../openFile';
import { confirmRemove } from '../remove';
import { proprietes } from '../proprietes';
import { mettreEnFond } from '../monFond';
import { recadrer } from '../viewer/recadrer';
import { datePhoto, parMois } from './dates';

interface Photo { p: Path; k: string; date: number; mtime: number; size: number; video: boolean }
const MAX = 5000;
const estPhoto = (n: string): boolean => isImageName(n) || (isMediaName(n) && !isAudioName(n));

/** Images et vidéos d'un dossier et de ses sous-dossiers. */
async function trouver(racine: Path, vivant: () => boolean): Promise<Photo[]> {
  const out: Photo[] = [], file: Path[] = [racine];
  while (file.length && out.length < MAX && vivant()) {
    const d = file.shift()!, [l, det] = await Promise.all([fs().list(d).catch(() => []), fs().details(d).catch(() => ({}) as Record<string, { size: number; mtime: number }>)]);
    for (const e of l) {
      const p = [...d, e.name];
      if (e.dir) { if (p.length - racine.length < 8) file.push(p); continue; }
      if (!estPhoto(e.name)) continue;
      const { size = 0, mtime = 0 } = det[e.name] ?? {};
      out.push({ p, k: p.join('/'), date: datePhoto(e.name, mtime), mtime, size, video: !e.image });
    }
  }
  return out;
}

/** Nom d'origine et taille : une photo copiée sous un nom déjà pris s'appelle « IMG_0001 - Copie.jpg ». */
export const cleImport = (nom: string, taille: number): string => `${nom.replace(/ - Copie( \(\d+\))?(?=\.[^.]*$|$)/, '')}|${taille}`;

/** Photos d'un téléphone qui ne sont pas encore sur l'ordinateur, copiées dans Images › nom du téléphone. */
async function importer(w: Win, i: number, dire: (t: string) => void): Promise<void> {
  const d = DRIVES[i], seg = d.seg ?? await openTel(d);
  dire(`Recherche des photos de « ${d.name} »…`);
  // « Stockage interne/DCIM » sur Android, « DCIM » ou « store_…/DCIM » ailleurs.
  const dcim: Path[] = [];
  for (const e of await fs().list([seg])) {
    if (e.name === 'DCIM') dcim.push([seg, 'DCIM']);
    else if (e.dir && (await fs().stat([seg, e.name, 'DCIM']))) dcim.push([seg, e.name, 'DCIM']);
  }
  const cible = [...fs().special.pictures, d.name.replace(/[/\\:]/g, '-')];
  // Même nom et même taille : déjà copiée. Un appareil redonne les mêmes noms (IMG_0001) à des photos différentes.
  const la = (await fs().stat(cible)) ? await fs().details(cible) : {};
  const deja = new Set(Object.entries(la).map(([n, x]) => cleImport(n, x.size)));
  const l = (await Promise.all(dcim.map(x => trouver(x, () => w.el.isConnected)))).flat().filter(x => !deja.has(cleImport(x.p.at(-1)!, x.size)));
  dire('');
  if (!l.length) { toast('Rien à importer', dcim.length ? `Les photos de « ${d.name} » sont déjà sur cet ordinateur.` : `Aucune photo trouvée sur « ${d.name} » : est-il déverrouillé ?`); return; }
  ask(w.el, `Copier ${l.length} photo${l.length > 1 ? 's et vidéos' : ''} de « ${d.name} » dans Images › ${cible.at(-1)} ? Rien n’est effacé sur le téléphone.`, null, async () => {
    let ok = 0; const ko: string[] = [];
    if (!(await fs().stat(cible))) await fs().mkdir(cible);
    for (const x of l) {
      if (!w.el.isConnected) break;
      dire(`Copie ${ok + ko.length + 1} sur ${l.length}…`);
      try { await fs().copy(x.p, cible); ok++; } catch (e) { ko.push(errText(e)); if (ko.length > 5 && !ok) break; }
    }
    dire('');
    toast(ok ? 'Photos importées' : 'Import impossible', `${ok} copiée${ok > 1 ? 's' : ''}${ko.length ? `, ${ko.length} en échec : ${ko[0]}` : ''}`, ko.length ? 'error' : 'notif');
  }, undefined, 'Copier');
}

/** Photos : toutes les images et vidéos du dossier Images, par mois. */
export function initPhotos(w: Win): void {
  let l: Photo[] = [], album = '', token = 0, charge = true, attente = 0;
  w.body.innerHTML = `<div class="ph"><div class="fbar"><select aria-label="Album"></select><span class="ph-n" role="status"></span><span class="ph-i"></span><button data-cam>Caméra</button></div><div class="ph-g"></div></div>`;
  const g = $('.ph-g', w.body), n = $('.ph-n', w.body), sel = $<HTMLSelectElement>('select', w.body), imp = $('.ph-i', w.body);
  const racine = () => fs().special.pictures, de = (k?: string) => l.find(x => x.k === k);
  const dossier = (x: Photo) => x.p.slice(racine().length, -1).join('/');
  const vu = () => l.filter(x => !album || dossier(x) === album);
  const cle = (x: Photo) => thumbKey(x.p, x.mtime, x.size);
  const thumbs = watchThumbs(g, el => { const x = de(el.dataset.p); return x ? { path: x.p, key: cle(x), size: x.size } : null; }, (el, u) => { el.innerHTML = `<img src="${u}" alt="" draggable="false">`; }, '[data-img]');
  const peindre = () => {
    const v = vu(), albums = [...new Set(l.map(dossier))].filter(Boolean).sort((a, b) => a.localeCompare(b, 'fr', { numeric: true })), haut = g.scrollTop;
    if (album && !albums.includes(album)) { album = ''; return peindre(); }
    sel.innerHTML = `<option value="">Toutes les photos</option>${albums.map(a => `<option${a === album ? ' selected' : ''} value="${esc(a)}">${esc(a.split('/').join(' › '))}</option>`).join('')}`;
    n.textContent = charge && !l.length ? 'Recherche…' : `${v.length} élément${v.length > 1 ? 's' : ''}${l.length >= MAX ? ` (les ${MAX} premiers)` : ''}`;
    g.innerHTML = v.length ? parMois(v).map(([m, x]) => `<h3>${m}</h3><div class="ph-m">${x.map(i => {
      const u = i.video ? '' : thumbOf(cle(i));
      return `<button data-p="${esc(i.k)}"${i.video ? '' : ' data-img'} title="${esc(i.p.at(-1))}" aria-label="${esc(i.p.at(-1))}">${u ? `<img src="${u}" alt="" draggable="false">` : `<svg viewBox="0 0 24 24">${i.video ? G.media : G.img}</svg>${i.video ? `<small>${esc(i.p.at(-1))}</small>` : ''}`}</button>`;
    }).join('')}</div>`).join('') : charge ? '' : `<div class="empty"><svg viewBox="0 0 24 24">${G.photos}</svg><p>Aucune photo dans ${esc(showPath(racine()))}.</p><p><small>Rangez-y vos images, branchez votre téléphone ou prenez une photo avec Caméra.</small></p></div>`;
    g.scrollTop = haut; thumbs.scan();
  };
  const tels = () => { imp.innerHTML = DRIVES.map((d, i) => (d.tel ? `<button data-tel="${i}">Importer de « ${esc(segLabel(d.name))} »</button>` : '')).join(''); };
  const lire = async () => {
    const t = ++token, v = await trouver(racine(), () => t === token && w.el.isConnected);
    if (t !== token || !w.el.isConnected) return;
    const meme = !charge && v.length === l.length && v.every((x, i) => x.k === l[i].k && x.mtime === l[i].mtime);
    l = v; charge = false; if (!meme) peindre();
  };
  w.refresh = () => { tels(); void lire(); };
  // Une copie de cent photos ne relit pas cent fois le dossier.
  const off = on('fs:changed', () => { clearTimeout(attente); attente = window.setTimeout(() => w.refresh!(), 400); });
  w.onclose = () => { off(); thumbs.stop(); clearTimeout(attente); };
  sel.onchange = () => { album = sel.value; g.scrollTop = 0; peindre(); };
  const rogner = (p: Path) => void recadrer(w.body, p, 0, x => { if (x) void openFile(x); });
  w.body.addEventListener('click', e => {
    const b = (e.target as Element).closest<HTMLElement>('button'); if (!b) return;
    if ('cam' in b.dataset) openApp('camera');
    else if (b.dataset.tel) { const x = b as HTMLButtonElement; x.disabled = true; importer(w, +b.dataset.tel, t => { n.textContent = t || `${vu().length} éléments`; }).catch(err => toast('Import impossible', errText(err), 'error')).finally(() => { x.disabled = false; }); }
    else if (b.dataset.p) { const x = de(b.dataset.p); if (x) void openFile(x.p); }
  });
  g.oncontextmenu = e => {
    const x = de((e.target as Element).closest<HTMLElement>('[data-p]')?.dataset.p); if (!x) return;
    e.preventDefault();
    menu(e.clientX, e.clientY, [['Ouvrir', () => void openFile(x.p)], ...(x.video ? [] : [['Recadrer…', () => rogner(x.p)], ['Utiliser comme fond d’écran', () => void mettreEnFond(x.p)]] as MenuItem[]),
      ['Ouvrir l’emplacement', () => openApp('files', x.p.slice(0, -1))], '-', ['Supprimer', () => confirmRemove(w.el, x.p), { rouge: true, k: 'Suppr' }], '-', ['Propriétés', () => void proprietes(w.el, [x.p])]]);
  };
  w.onkey = e => {
    if ($('.rogne,.dlg', w.el)) return;
    const all = $$<HTMLElement>('[data-p]', g), i = all.indexOf(document.activeElement as HTMLElement);
    if (e.key === 'Delete' && i >= 0) { e.preventDefault(); confirmRemove(w.el, de(all[i].dataset.p)!.p); return; }
    if (!/^Arrow/.test(e.key) || e.ctrlKey || e.altKey || !all.length || (e.target as Element).closest('select')) return;
    e.preventDefault();
    let j = i < 0 ? 0 : i + ({ ArrowLeft: -1, ArrowRight: 1 }[e.key] ?? 0);
    if (i >= 0 && /Up|Down/.test(e.key)) {
      // Ligne voisine : l'élément le plus proche au-dessus ou au-dessous, même dans un autre mois.
      const r = all[i].getBoundingClientRect(), s = e.key === 'ArrowDown' ? 1 : -1; let mieux = Infinity;
      all.forEach((x, m) => { const o = x.getBoundingClientRect(), dy = (o.top - r.top) * s; if (dy < 5) return; const v = dy * 1000 + Math.abs(o.left - r.left); if (v < mieux) { mieux = v; j = m; } });
    }
    const x = all[Math.max(0, Math.min(all.length - 1, j))]; x.focus(); x.scrollIntoView({ block: 'nearest' });
  };
  peindre(); w.refresh();
}
