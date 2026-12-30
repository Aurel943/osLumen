import './camera.css';
import { $, esc } from '../../core/dom';
import { on } from '../../core/bus';
import { inTauri } from '../../core/env';
import { store } from '../../core/store';
import { freeName, fs, type Path } from '../../fs';
import { errText } from '../../system/controls';
import { horodate } from '../../system/regles';
import { toast } from '../../shell/toast';
import { isLocked } from '../../shell/session';
import { isMin, openApp, type Win } from '../../wm/wm';
import { openFile } from '../openFile';

export interface Cam { id: string; nom: string }
/** D'où viennent les images : le système (capteurs.rs) dans l'appli, le navigateur sur le site. */
export interface Source {
  liste(): Promise<Cam[]>;
  /** Allume la caméra ; `film` : enregistre aussi une vidéo dans ce fichier. */
  debut(id: string, film: Path | null, son: boolean): Promise<void>;
  /** Image actuelle, en JPEG. */
  photo(): Promise<Uint8Array>;
  /** Éteint la caméra, le film éventuel est terminé. */
  fin(): Promise<void>;
}
async function call<T>(cmd: string, args?: Record<string, unknown>): Promise<T> { const { invoke } = await import('@tauri-apps/api/core'); return invoke<T>(cmd, args); }

export function systeme(cv: HTMLCanvasElement, perdue: (e: unknown) => void): Source {
  let tour = 0, der: Uint8Array | null = null;
  const boucle = async (t: number) => {
    const x = cv.getContext('2d')!;
    for (let n = 0; t === tour;) {
      try {
        const b = new Uint8Array(await call<ArrayBuffer>('camera_image', { n }));
        if (t !== tour) return;
        n = Number(new DataView(b.buffer, b.byteOffset).getBigUint64(0, true)); der = b.slice(8);
        const i = await createImageBitmap(new Blob([der as BlobPart], { type: 'image/jpeg' }));
        if (cv.width !== i.width || cv.height !== i.height) { cv.width = i.width; cv.height = i.height; }
        x.drawImage(i, 0, 0); i.close();
      } catch (e) { if (t === tour) { tour++; perdue(e); } return; }
    }
  };
  return {
    liste: () => call<Cam[]>('cameras'),
    async debut(id, film, son) { tour++; await call('camera_debut', { id, film: film && film.join('/'), son }); void boucle(++tour); },
    async photo() { if (!der) throw new Error('la caméra n’a pas encore donné d’image'); return der; },
    async fin() { tour++; der = null; await call('camera_fin'); }
  };
}

export function navigateur(v: HTMLVideoElement): Source {
  let flux: MediaStream | null = null, film: { rec: MediaRecorder; fini: Promise<void> } | null = null;
  const stop = async () => { if (film) { const f = film; film = null; if (f.rec.state !== 'inactive') f.rec.stop(); await f.fini; } flux?.getTracks().forEach(t => t.stop()); flux = null; v.srcObject = null; };
  return {
    async liste() { if (!navigator.mediaDevices?.enumerateDevices) return []; return (await navigator.mediaDevices.enumerateDevices()).filter(d => d.kind === 'videoinput').map((d, i) => ({ id: d.deviceId, nom: d.label || `Caméra ${i + 1}` })); },
    async debut(id, chemin, son) {
      await stop();
      flux = await navigator.mediaDevices.getUserMedia({ video: { ...(id ? { deviceId: { exact: id } } : {}), width: { ideal: 1280 }, height: { ideal: 720 } }, audio: !!chemin && son });
      v.srcObject = flux; await v.play();
      if (!chemin) return;
      const type = ['video/webm;codecs=vp8,opus', 'video/webm'].find(t => MediaRecorder.isTypeSupported(t)), bouts: Blob[] = [];
      const rec = new MediaRecorder(flux, type ? { mimeType: type } : undefined);
      rec.ondataavailable = e => { if (e.data.size) bouts.push(e.data); };
      const fini = new Promise<void>((ok, non) => { rec.onstop = () => { void new Blob(bouts).arrayBuffer().then(b => fs().writeBytes(chemin, new Uint8Array(b))).then(ok, non); }; });
      rec.start(1000); film = { rec, fini };
    },
    async photo() {
      const c = document.createElement('canvas'); c.width = v.videoWidth; c.height = v.videoHeight; c.getContext('2d')!.drawImage(v, 0, 0);
      const b = await new Promise<Blob | null>(ok => c.toBlob(ok, 'image/jpeg', .92)); if (!b) throw new Error('la caméra n’a pas encore donné d’image');
      return new Uint8Array(await b.arrayBuffer());
    },
    fin: stop
  };
}

/** Nom d'une photo ou d'une vidéo, dans Images › Caméra. */
async function nouveau(quoi: string, ext: string): Promise<Path> {
  const pics = fs().special.pictures, d = [...pics, 'Caméra'], t = new Date(), z = (n: number) => String(n).padStart(2, '0');
  for (const x of [pics, d]) if (!(await fs().stat(x))) await fs().mkdir(x);
  return [...d, await freeName(d, `${quoi} du ${z(t.getDate())}-${z(t.getMonth() + 1)}-${t.getFullYear()} à ${z(t.getHours())}.${z(t.getMinutes())}.${z(t.getSeconds())}`, ext)];
}

/** Caméra : photos et vidéos. Elle s'éteint dès que la fenêtre est réduite, fermée ou l'écran verrouillé. */
export function initCamera(w: Win): void {
  const G2 = store.get<{ id?: string; miroir?: boolean; son?: boolean }>('camera', {}), opt = { id: '', miroir: true, son: true, ...G2 };
  w.body.innerHTML = `<div class="cam"><div class="cam-v">${inTauri() ? '<canvas></canvas>' : '<video muted playsinline></video>'}<div class="cam-m" role="status"></div><b class="cam-t" hidden></b></div>
<div class="cam-b"><span><select aria-label="Caméra" hidden></select><label><input type="checkbox" name="miroir"> Miroir</label><label><input type="checkbox" name="son"> Micro</label></span>
<span><button class="cam-p" data-photo title="Prendre une photo (Espace)" aria-label="Prendre une photo" disabled></button><button class="cam-f" data-film title="Filmer" aria-label="Filmer" disabled></button></span>
<span><button data-voir hidden>Dernière prise</button><button data-photos>Photos</button></span></div></div>`;
  const vue = $<HTMLCanvasElement & HTMLVideoElement>('canvas,video', w.body), dire = $('.cam-m', w.body), sel = $<HTMLSelectElement>('select', w.body), T = $('.cam-t', w.body);
  const bp = $<HTMLButtonElement>('[data-photo]', w.body), bf = $<HTMLButtonElement>('[data-film]', w.body), voir = $('[data-voir]', w.body), miroir = $<HTMLInputElement>('[name=miroir]', w.body), son = $<HTMLInputElement>('[name=son]', w.body);
  let marche = false, occupe = false, film: Path | null = null, depuis = 0, tic = 0, dernier: Path | null = null;
  const garder = () => store.set('camera', opt);
  const etat = (t: string, bouton = '') => { dire.innerHTML = t ? `<p>${esc(t)}</p>${bouton ? `<button class="pri" data-go>${bouton}</button>` : ''}` : ''; vue.hidden = !!t; };
  const boutons = () => {
    bp.disabled = bf.disabled = !marche || occupe; bf.classList.toggle('on', !!film); sel.disabled = son.disabled = !!film;
    bf.title = film ? 'Arrêter' : 'Filmer'; bf.setAttribute('aria-label', bf.title); T.hidden = !film; voir.hidden = !dernier;
  };
  const finFilm = () => { clearInterval(tic); if (film) { dernier = film; toast('Vidéo enregistrée', `Images › Caméra › ${film.at(-1)}`, null, ['ouvrir', film]); } film = null; boutons(); };
  const src = inTauri() ? systeme(vue, e => { marche = false; finFilm(); const r = errText(e); etat(r === 'arret' ? 'La caméra s’est éteinte.' : `Caméra arrêtée : ${r}.`, 'Rallumer'); }) : navigateur(vue);
  const allumer = async (chemin: Path | null = null) => {
    if (occupe) return; occupe = true; boutons();
    if (!marche) etat('Ouverture de la caméra…');
    try {
      let l = await src.liste();
      if (!l.length) throw new Error(inTauri() || !navigator.mediaDevices ? 'aucune caméra' : 'aucune caméra trouvée par le navigateur');
      if (!l.some(c => c.id === opt.id)) opt.id = l[0].id;
      await src.debut(opt.id, chemin, son.checked);
      // Le navigateur ne donne le nom des caméras qu'une fois l'accès accordé.
      if (!inTauri()) { l = await src.liste(); if (!opt.id) opt.id = l[0]?.id ?? ''; }
      sel.innerHTML = l.map(c => `<option value="${esc(c.id)}"${c.id === opt.id ? ' selected' : ''}>${esc(c.nom)}</option>`).join(''); sel.hidden = l.length < 2;
      if (!w.el.isConnected || isMin(w)) { marche = false; await src.fin(); return; }
      marche = true; film = chemin; etat('');
      if (film) { depuis = Date.now(); T.textContent = '0:00'; tic = window.setInterval(() => { T.textContent = horodate(Date.now() - depuis); }, 500); }
    } catch (e) {
      const non = e instanceof DOMException && e.name === 'NotAllowedError', r = errText(e); marche = false;
      etat(non ? 'Le navigateur n’a pas donné accès à la caméra.' : r === 'aucune caméra' ? 'Aucune caméra : branchez-en une, puis réessayez.' : `Caméra indisponible : ${r}.`, 'Réessayer');
    } finally { occupe = false; boutons(); }
  };
  const eteindre = async () => { if (!marche) return; marche = false; await src.fin().catch(e => toast('Vidéo non enregistrée', errText(e), 'error')); finFilm(); };
  const photo = async () => {
    if (!marche || occupe) return; occupe = true; boutons();
    try {
      const b = await src.photo(), p = await nouveau('Photo', '.jpg');
      vue.classList.remove('flash1'); void vue.offsetWidth; vue.classList.add('flash1');
      await fs().writeBytes(p, b); dernier = p;
    } catch (e) { toast('Photo impossible', errText(e), 'error'); } finally { occupe = false; boutons(); }
  };
  const filmer = async () => {
    if (occupe) return;
    if (film) { occupe = true; boutons(); try { await src.fin(); finFilm(); } catch (e) { film = null; toast('Vidéo non enregistrée', errText(e), 'error'); } occupe = false; void allumer(); }
    else void allumer(await nouveau('Vidéo', '.webm'));
  };
  const reflet = () => vue.classList.toggle('miroir', miroir.checked);
  miroir.checked = opt.miroir; son.checked = opt.son; reflet();
  miroir.onchange = () => { opt.miroir = miroir.checked; reflet(); garder(); };
  son.onchange = () => { opt.son = son.checked; garder(); };
  sel.onchange = () => { opt.id = sel.value; garder(); void allumer(); };
  w.body.addEventListener('click', e => {
    const b = (e.target as Element).closest<HTMLElement>('button'); if (!b) return;
    if ('photo' in b.dataset) void photo(); else if ('film' in b.dataset) void filmer(); else if ('go' in b.dataset) void allumer();
    else if ('photos' in b.dataset) openApp('photos'); else if ('voir' in b.dataset && dernier) void openFile(dernier);
  });
  w.onkey = e => { if (e.key === ' ' && !e.repeat && !(e.target as Element).closest('button,input,select')) { e.preventDefault(); void photo(); } };
  // Réduite ou derrière l'écran de verrouillage, la caméra ne reste jamais allumée.
  let eteinte = false;
  const off = on('wm:change', () => {
    if (!w.el.isConnected) return;
    if (isMin(w) && marche) { eteinte = true; void eteindre(); } else if (!isMin(w) && eteinte && !isLocked()) { eteinte = false; void allumer(); }
  });
  const offL = on('lock', () => { if (marche) { void eteindre(); etat('La caméra s’est éteinte.', 'Rallumer'); } });
  w.onclose = () => { off(); offL(); if (film || marche) void eteindre(); else void src.fin().catch(() => {}); };
  boutons();
  // Sur le site, l'accès n'est demandé qu'après un clic.
  if (inTauri()) void allumer(); else etat('La caméra s’allume seulement quand vous le demandez.', 'Allumer la caméra');
}
