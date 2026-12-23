import './scan.css';
import { esc } from '../../core/dom';
import { inTauri } from '../../core/env';
import { fs, freeName, type Path } from '../../fs';
import type { Win } from '../../wm/wm';
import { toast } from '../../shell/toast';
import { errText } from '../../system/controls';
import { openFile } from '../openFile';
import { makePdf, type Page } from './pdf';

interface Scanner { id: string; name: string }
interface Options { modes: string[]; sources: string[]; resolutions: number[] }
interface Shot { blob: Blob; url: string; dpi: number }

async function call<T>(cmd: string, args?: Record<string, unknown>): Promise<T> {
  const { invoke } = await import('@tauri-apps/api/core');
  return invoke<T>(cmd, args);
}
/** Les réglages gardent leur nom d'origine pour l'appareil ; seuls les plus courants sont traduits. */
const WORDS: [RegExp, string][] = [[/24.?bit|^colou?r/i, 'Couleur'], [/gr[ae]y/i, 'Niveaux de gris'], [/line.?art|black|binary|halftone/i, 'Noir et blanc'], [/duplex/i, 'Chargeur, recto verso'], [/adf|feeder/i, 'Chargeur de feuilles'], [/flatbed|platen/i, 'Vitre']];
const word = (s: string) => WORDS.find(([r]) => r.test(s))?.[1] ?? s;

/** Numérisation : un scanner branché ou du réseau, plusieurs pages, enregistrées en PDF ou en images. */
export function initScan(w: Win): void {
  if (!inTauri()) {
    w.body.innerHTML = '<div class="scn"><div class="pages"><p class="mut">Dans Lumen OS installé, cette appli numérise vos papiers avec un scanner ou une imprimante multifonction, branchée ou sur le Wi-Fi, et les enregistre en PDF ou en images. Un site web n’a pas accès à votre scanner.</p></div></div>';
    return;
  }
  let list: Scanner[] | null = null, id = '', opt: Options | null = null, error = '', mode = '', source = '', dpi = 0, running = false, pct = 0, busy = false;
  const shots: Shot[] = [];
  let stop: () => void = () => {};
  void import('@tauri-apps/api/event').then(async m => { stop = await m.listen<number>('scan', e => { pct = e.payload; const p = w.body.querySelector('progress'); if (p) p.value = pct; }); if (!w.el.isConnected) stop(); });

  const sel = (n: string, label: string, l: [string, string][], cur: string) => (l.length > 1 ? `<label>${label}<select name="${n}" ${running ? 'disabled' : ''}>${l.map(([v, t]) => `<option value="${esc(v)}" ${v === cur ? 'selected' : ''}>${esc(t)}</option>`).join('')}</select></label>` : '');
  const draw = () => {
    if (!w.el.isConnected) return;
    const side = list === null ? '<p class="mut">Recherche des scanners… (une vingtaine de secondes)</p>' : !list.length
      ? '<p class="mut">Aucun scanner trouvé. Allumez-le et vérifiez son câble ; sur le Wi-Fi, il doit être sur le même réseau.</p><button data-a="find">Rechercher à nouveau</button>'
      : `${sel('id', 'Scanner', list.map(s => [s.id, s.name]), id)}${list.length === 1 ? `<b>${esc(list[0].name)}</b>` : ''}
${!opt ? (error ? '' : '<p class="mut">Lecture des réglages…</p>') : sel('source', 'Papier', opt.sources.map(s => [s, word(s)]), source) + sel('mode', 'Couleurs', opt.modes.map(s => [s, word(s)]), mode) + sel('dpi', 'Qualité', opt.resolutions.map(r => [String(r), `${r} ppp${r === 300 ? ' (documents)' : r === 600 ? ' (photos)' : ''}`]), String(dpi))}
${running ? `<progress max="100" value="${pct}" aria-label="Avancement"></progress><button data-a="stop">Arrêter</button>` : `<button class="pri" data-a="go" ${opt ? '' : 'disabled'}>${shots.length ? 'Numériser une autre page' : 'Numériser'}</button>`}
<button data-a="find" ${running ? 'disabled' : ''}>Rechercher à nouveau</button>`;
    w.body.innerHTML = `<div class="scn"><aside>${side}${error ? `<p class="mut" role="alert">${esc(error)}</p>` : ''}${shots.length ? `<button class="pri" data-a="pdf" ${busy || running ? 'disabled' : ''}>Enregistrer en PDF</button><button data-a="png" ${busy || running ? 'disabled' : ''}>Enregistrer en image${shots.length > 1 ? 's' : ''}</button>` : ''}</aside>
<div class="pages">${shots.map((s, i) => `<figure><img src="${s.url}" alt="Page ${i + 1}"><figcaption>Page ${i + 1}<button data-a="del" data-i="${i}" ${busy ? 'disabled' : ''} aria-label="Retirer la page ${i + 1}">Retirer</button></figcaption></figure>`).join('') || '<p class="mut">Les pages numérisées apparaîtront ici.</p>'}</div></div>`;
  };
  const fail = (e: unknown) => { const m = errText(e); error = m[0].toUpperCase() + m.slice(1) + '.'; };
  const options = async () => {
    opt = null; error = ''; draw();
    try {
      opt = await call<Options>('scan_options', { id });
      mode = opt.modes.find(m => word(m) === 'Couleur') ?? opt.modes[0] ?? '';
      source = opt.sources.find(s => word(s) === 'Vitre') ?? opt.sources[0] ?? '';
      dpi = opt.resolutions.includes(300) ? 300 : opt.resolutions[0] ?? 0;
    } catch (e) { fail(e); }
    draw();
  };
  const find = async () => {
    list = null; error = ''; draw();
    try { list = await call<Scanner[]>('scan_list'); } catch (e) { list = []; fail(e); }
    id = list.some(s => s.id === id) ? id : list[0]?.id ?? '';
    if (id) await options(); else draw();
  };
  const go = async () => {
    running = true; pct = 0; error = ''; draw();
    try {
      const n = await call<number>('scan_run', { id, mode, source, resolution: dpi });
      for (let i = 1; i <= n; i++) { const blob = new Blob([await call<ArrayBuffer>('scan_page', { n: i })], { type: 'image/png' }); shots.push({ blob, url: URL.createObjectURL(blob), dpi: dpi || 300 }); }
    } catch (e) { fail(e); }
    running = false; draw();
  };
  const jpeg = async (s: Shot): Promise<Page> => {
    const b = await createImageBitmap(s.blob), c = document.createElement('canvas'); c.width = b.width; c.height = b.height;
    c.getContext('2d')!.drawImage(b, 0, 0); b.close();
    const j = await new Promise<Blob | null>(r => { c.toBlob(r, 'image/jpeg', 0.85); });
    if (!j) throw new Error('page trop grande');
    return { jpeg: new Uint8Array(await j.arrayBuffer()), w: c.width, h: c.height, dpi: s.dpi };
  };
  const save = async (pdf: boolean) => {
    busy = true; draw();
    try {
      const dir: Path = [...(pdf ? fs().special.documents : fs().special.pictures)], base = `Numérisation du ${new Date().toLocaleDateString('fr-FR').replaceAll('/', '-')}`;
      if (!(await fs().stat(dir))) await fs().mkdir(dir).catch(() => { /* créé entre-temps */ });
      let last: Path = dir;
      if (pdf) { const pages: Page[] = []; for (const s of shots) pages.push(await jpeg(s)); last = [...dir, await freeName(dir, base, '.pdf')]; await fs().writeBytes(last, makePdf(pages)); }
      else for (const s of shots) { last = [...dir, await freeName(dir, base, '.png')]; await fs().writeBytes(last, new Uint8Array(await s.blob.arrayBuffer())); }
      toast('Numérisation enregistrée', `« ${last.at(-1)} », dans ${dir.at(-1)}. Cliquez pour l’ouvrir.`, 'notif', () => { void openFile(last); });
    } catch (e) { toast('Enregistrement impossible', errText(e), 'error'); }
    busy = false; draw();
  };
  w.body.addEventListener('change', e => {
    const t = e.target as HTMLSelectElement;
    if (t.name === 'id') { id = t.value; void options(); } else if (t.name === 'mode') mode = t.value; else if (t.name === 'source') source = t.value; else if (t.name === 'dpi') dpi = +t.value;
  });
  w.body.addEventListener('click', e => {
    const b = (e.target as Element).closest<HTMLElement>('[data-a]'); if (!b) return;
    const a = b.dataset.a;
    if (a === 'find') void find(); else if (a === 'go') void go(); else if (a === 'stop') void call('scan_stop'); else if (a === 'pdf' || a === 'png') void save(a === 'pdf');
    else if (a === 'del') { URL.revokeObjectURL(shots.splice(+b.dataset.i!, 1)[0].url); draw(); }
  });
  w.onclose = () => { stop(); if (running) void call('scan_stop'); shots.forEach(s => URL.revokeObjectURL(s.url)); };
  draw(); void find();
}
