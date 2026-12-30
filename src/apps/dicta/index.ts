import './dicta.css';
import { $, esc } from '../../core/dom';
import { G } from '../../core/glyphs';
import { on } from '../../core/bus';
import { inTauri } from '../../core/env';
import { freeName, fs, isMediaName, type Path } from '../../fs';
import { errText } from '../../system/controls';
import { horodate } from '../../system/regles';
import { bytes } from '../../system/info';
import { toast } from '../../shell/toast';
import { close, type Win } from '../../wm/wm';
import { ask } from '../../wm/dialog';
import { confirmRemove } from '../remove';
import { datePhoto } from '../photos/dates';

const POINTS = 90;
async function call<T>(cmd: string, args?: Record<string, unknown>): Promise<T> { const { invoke } = await import('@tauri-apps/api/core'); return invoke<T>(cmd, args); }
/** Prise en cours : volume du micro (0 à 1), et fin. */
interface Prise { niveau(): Promise<number>; fin(): Promise<void> }

/** Volume d'un micro du navigateur, sur la même échelle que celui du système ; `fin` ferme le micro. */
export function ecouter(flux: MediaStream): { niveau(): number; fin(): void } {
  const ctx = new AudioContext(), a = ctx.createAnalyser(), t = new Uint8Array(a.fftSize = 1024);
  ctx.createMediaStreamSource(flux).connect(a);
  return {
    niveau() { a.getByteTimeDomainData(t); const m = Math.sqrt(t.reduce((s, x) => s + (x - 128) ** 2, 0) / t.length) / 128; return Math.max(0, Math.min(1, (20 * Math.log10(m || 1e-4) + 55) / 55)); },
    fin() { flux.getTracks().forEach(x => x.stop()); void ctx.close(); }
  };
}

async function prendre(p: Path): Promise<Prise> {
  if (inTauri()) { await call('dictee_debut', { path: p.join('/') }); return { niveau: () => call<number>('dictee_niveau'), fin: async () => { await call('dictee_fin'); } }; }
  const flux = await navigator.mediaDevices.getUserMedia({ audio: true }), e = ecouter(flux), bouts: Blob[] = [];
  const rec = new MediaRecorder(flux), fini = new Promise<void>(ok => { rec.onstop = () => ok(); });
  rec.ondataavailable = e => { if (e.data.size) bouts.push(e.data); };
  rec.start(1000);
  return {
    niveau: async () => e.niveau(),
    async fin() { rec.stop(); await fini; e.fin(); await fs().writeBytes(p, new Uint8Array(await new Blob(bouts).arrayBuffer())); }
  };
}
/** Le navigateur choisit son format ; dans l'appli, toujours Ogg Opus. */
const ext = (): string => (inTauri() || (typeof MediaRecorder !== 'undefined' && MediaRecorder.isTypeSupported('audio/ogg') && !MediaRecorder.isTypeSupported('audio/webm')) ? '.ogg' : '.webm');

/** Dictaphone : enregistre le micro et range les prises dans Documents › Enregistrements vocaux. */
export function initDicta(w: Win): void {
  w.body.innerHTML = `<div class="dic"><div class="dic-h"><canvas aria-hidden="true"></canvas><b role="timer">0:00</b><button class="dic-r" aria-label="Enregistrer" title="Enregistrer"><svg viewBox="0 0 24 24">${G.micro}</svg></button><p class="mut" role="status">Appuyez pour enregistrer</p></div><div class="dic-l"></div></div>`;
  const cv = $<HTMLCanvasElement>('canvas', w.body), T = $('b', w.body), b = $<HTMLButtonElement>('.dic-r', w.body), dire = $('p', w.body), L = $('.dic-l', w.body);
  const dossier = (): Path => [...fs().special.documents, 'Enregistrements vocaux'];
  let prise: Prise | null = null, chemin: Path | null = null, depuis = 0, tic = 0, occupe = false, vols: number[] = [], url = '', liste: { n: string; date: number; size: number }[] = [], joue = '';
  const dessiner = () => {
    const r = cv.getBoundingClientRect(), k = devicePixelRatio || 1, x = cv.getContext('2d')!; cv.width = r.width * k; cv.height = r.height * k;
    x.fillStyle = getComputedStyle(w.el).getPropertyValue('--ac') || '#ff7a59';
    const l = cv.width / POINTS;
    for (let i = 0; i < POINTS; i++) { const v = vols[vols.length - POINTS + i] ?? 0, h = Math.max(2 * k, v * v * cv.height * .95); x.fillRect(i * l + l * .2, (cv.height - h) / 2, l * .6, h); }
  };
  const lire = async () => {
    const d = dossier(), l = (await fs().list(d).catch(() => [])).filter(e => !e.dir && isMediaName(e.name)), det = l.length ? await fs().details(d) : {};
    liste = l.map(e => ({ n: e.name, date: datePhoto(e.name, det[e.name]?.mtime ?? 0), size: det[e.name]?.size ?? 0 })).filter(e => !(prise && chemin?.at(-1) === e.n)).sort((a, z) => z.date - a.date);
    if (!w.el.isConnected) return;
    // La prise qu'on écoute n'est pas coupée par le rafraîchissement.
    const son = L.querySelector('audio');
    L.innerHTML = liste.map((e, i) => `<div class="dic-e" data-i="${i}"><button data-j title="Écouter" aria-label="Écouter ${esc(e.n)}"><svg viewBox="0 0 24 24"><path d="M9 7v10l8-5z"/></svg></button><span><b>${esc(e.n.replace(/\.[^.]+$/, ''))}</b><small>${new Date(e.date).toLocaleString('fr-FR', { dateStyle: 'medium', timeStyle: 'short' })} · ${bytes(e.size)}</small></span><button data-r>Renommer</button><button data-x aria-label="Supprimer ${esc(e.n)}">Supprimer</button></div>`).join('') || '<p class="empty mut">Vos enregistrements s’afficheront ici.</p>';
    const ou = son && liste.findIndex(e => e.n === joue); if (son && ou !== null && ou >= 0) $(`[data-i="${ou}"]`, L).append(son);
  };
  const boutons = () => { b.classList.toggle('on', !!prise); b.disabled = occupe; b.title = prise ? 'Arrêter' : 'Enregistrer'; b.setAttribute('aria-label', b.title); };
  const fin = async (raison = '') => {
    if (!prise || occupe) return; occupe = true; clearInterval(tic); const p = prise, c = chemin!; prise = null; boutons();
    try { await p.fin(); dire.textContent = 'Enregistré'; toast(raison ? 'Enregistrement interrompu' : 'Enregistrement terminé', `${raison ? raison + '. ' : ''}${c.at(-1)}`, null); } catch (e) { toast('Enregistrement perdu', errText(e), 'error'); }
    occupe = false; boutons(); void lire();
  };
  const debut = async () => {
    if (prise || occupe) return; occupe = true; boutons(); taire(); dire.textContent = 'Ouverture du micro…';
    try {
      const d = dossier(), t = new Date(), z = (n: number) => String(n).padStart(2, '0');
      if (!(await fs().stat(d))) await fs().mkdir(d);
      chemin = [...d, await freeName(d, `Note vocale du ${z(t.getDate())}-${z(t.getMonth() + 1)}-${t.getFullYear()} à ${z(t.getHours())}.${z(t.getMinutes())}.${z(t.getSeconds())}`, ext())];
      prise = await prendre(chemin);
      // Fenêtre fermée pendant l'ouverture du micro : il ne doit pas continuer d'enregistrer, sans rien à l'écran.
      if (w.ferme) { occupe = false; await fin(); return; }
      vols = []; depuis = Date.now(); dire.textContent = 'Enregistrement en cours';
      tic = window.setInterval(() => { T.textContent = horodate(Date.now() - depuis); prise?.niveau().then(v => { vols.push(v); if (vols.length > POINTS) vols.shift(); dessiner(); }, e => { const r = errText(e); void fin(r === 'arret' ? 'Le micro a été coupé' : r); }); }, 100);
    } catch (e) { dire.textContent = e instanceof DOMException && e.name === 'NotAllowedError' ? 'Le navigateur n’a pas donné accès au micro.' : `Micro indisponible : ${errText(e)}.`; }
    occupe = false; boutons();
  };
  const taire = () => { L.querySelector('audio')?.remove(); if (url) fs().mediaClose(url); url = joue = ''; };
  const ecouter = async (i: number) => {
    const n = liste[i].n, deja = joue === n; taire(); if (deja) return;
    joue = n;
    try {
      const u = await fs().mediaURL([...dossier(), n]); if (joue !== n || w.ferme) { fs().mediaClose(u); return; }
      url = u; const a = document.createElement('audio'); a.controls = a.autoplay = true; a.src = u; a.onerror = () => toast('Lecture impossible', n, 'error');
      L.querySelector(`[data-i="${liste.findIndex(e => e.n === n)}"]`)?.append(a);
    } catch (e) { toast('Lecture impossible', errText(e), 'error'); }
  };
  b.onclick = () => void (prise ? fin() : debut());
  L.onclick = e => {
    const x = (e.target as Element).closest<HTMLElement>('button'), i = +((x?.closest('[data-i]') as HTMLElement)?.dataset.i ?? -1); if (!x || i < 0) return;
    const p = [...dossier(), liste[i].n];
    if ('j' in x.dataset) void ecouter(i);
    else if ('x' in x.dataset) { if (joue === liste[i].n) taire(); confirmRemove(w.el, p); }
    else if ('r' in x.dataset) {
      const e0 = /\.[^.]+$/.exec(liste[i].n)![0], base = liste[i].n.slice(0, -e0.length);
      ask(w.el, 'Nouveau nom', base, v => { v = v.trim(); if (v && v !== base) { if (joue === liste[i].n) taire(); fs().rename(p, v + e0).catch(err => toast('Renommage impossible', errText(err), 'error')); } });
    }
  };
  w.refresh = () => void lire();
  w.onresize = dessiner;
  const off = on('fs:changed', () => void lire()), offL = on('lock', () => void fin('Écran verrouillé'));
  w.onclose = () => { off(); offL(); taire(); void fin(); };
  w.canClose = () => { if (!prise) return true; ask(w.el, 'Arrêter l’enregistrement et fermer ? Ce qui est enregistré est gardé.', null, () => void fin().then(() => close(w))); return false; };
  void lire(); requestAnimationFrame(dessiner); boutons();
}
