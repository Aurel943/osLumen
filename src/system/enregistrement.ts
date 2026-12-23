/**
 * Enregistrement vidéo de l'écran, rangé dans Images › Captures d'écran. Dans la session Lumen OS, tout l'écran, avec le
 * son de l'ordinateur et du micro (enregistrement.rs) ; sur le site, le partage d'écran du navigateur.
 */
import { $ } from '../core/dom';
import { emit, on } from '../core/bus';
import { inTauri } from '../core/env';
import { store } from '../core/store';
import { fs, type Path } from '../fs';
import { toast } from '../shell/toast';
import { errText, isSession } from './controls';
import { nouveauFichier } from './screenshot';
import { horodate } from './regles';

export interface Options { son: boolean; micro: boolean }
export const options = (): Options => ({ son: true, micro: false, ...store.get<Partial<Options>>('enregistrement', {}) });
export const garderOptions = (o: Options): void => { store.set('enregistrement', o); };

/** Enregistrement en cours : début (ms), 0 sinon. */
export let depuis = 0;
let chemin: Path | null = null, occupe = false, ouvrir: (p: Path) => void = () => { /* fixé par initEnregistrement */ };
let flux: { rec: MediaRecorder; pistes: MediaStreamTrack[]; fin: Promise<Blob>; ctx?: AudioContext } | null = null;

async function call<T>(cmd: string, args?: Record<string, unknown>): Promise<T> {
  const { invoke } = await import('@tauri-apps/api/core');
  return invoke<T>(cmd, args);
}

export const peutEnregistrer = async (): Promise<boolean> => (inTauri() ? isSession() : !!navigator.mediaDevices?.getDisplayMedia && typeof MediaRecorder !== 'undefined');

function debutSite(s: MediaStream, micro: MediaStream | null): void {
  const pistes = [...s.getTracks(), ...(micro?.getTracks() ?? [])], sons = [s, micro].filter((x): x is MediaStream => !!x?.getAudioTracks().length);
  let son = sons[0]?.getAudioTracks() ?? [], ctx: AudioContext | undefined;
  // Deux sons : mélangés en un seul, un enregistreur n'en garde qu'un.
  if (sons.length > 1) {
    ctx = new AudioContext();
    const d = ctx.createMediaStreamDestination();
    sons.forEach(x => ctx!.createMediaStreamSource(x).connect(d));
    son = d.stream.getAudioTracks();
  }
  const type = ['video/webm;codecs=vp9,opus', 'video/webm;codecs=vp8,opus', 'video/webm'].find(t => MediaRecorder.isTypeSupported(t));
  const rec = new MediaRecorder(new MediaStream([...s.getVideoTracks(), ...son]), type ? { mimeType: type } : undefined), bouts: Blob[] = [];
  rec.ondataavailable = e => { if (e.data.size) bouts.push(e.data); };
  const fin = new Promise<Blob>(ok => { rec.onstop = () => ok(new Blob(bouts, { type: 'video/webm' })); });
  // « Arrêter le partage » du navigateur.
  s.getVideoTracks()[0].onended = () => void arreter();
  rec.start(1000);
  flux = { rec, pistes, fin, ctx };
}

export async function demarrer(o: Options = options()): Promise<boolean> {
  if (depuis || occupe) return false;
  occupe = true;
  try {
    if (inTauri()) {
      chemin = await nouveauFichier('Enregistrement', '.webm');
      await call('enregistrer_debut', { path: chemin.join('/'), son: o.son, micro: o.micro });
    } else {
      const s = await navigator.mediaDevices.getDisplayMedia({ video: true, audio: o.son });
      const m = o.micro ? await navigator.mediaDevices.getUserMedia({ audio: true }).catch(() => { toast('Micro refusé', 'L’enregistrement continue sans lui.'); return null; }) : null;
      debutSite(s, m);
    }
    depuis = Date.now(); emit('enregistrement');
    return true;
  } catch (e) {
    // « arret » : la raison arrive par l'événement ; partage refusé : rien à dire.
    if (!(e instanceof DOMException && e.name === 'NotAllowedError') && errText(e) !== 'arret') toast('Enregistrement impossible', errText(e), 'error');
    return false;
  } finally { occupe = false; }
}

interface Fini { taille: number; erreur: string | null }
function bilan(f: Fini | null): void {
  const p = chemin;
  depuis = 0; chemin = null; emit('enregistrement'); emit('fs:changed');
  if (f?.erreur && f.taille < 4096) toast('Enregistrement impossible', f.erreur, 'error');
  else if (p && f) toast(f.erreur ? 'Enregistrement interrompu' : 'Vidéo enregistrée', `${f.erreur ? f.erreur + '. ' : ''}Images › Captures d’écran › ${p.at(-1)}`, f.erreur ? 'error' : null, () => ouvrir(p));
}

export async function arreter(): Promise<void> {
  if (!depuis || occupe) return;
  occupe = true;
  try {
    if (inTauri()) { bilan(await call<Fini | null>('enregistrer_fin')); return; }
    const x = flux!; flux = null;
    if (x.rec.state !== 'inactive') x.rec.stop();
    x.pistes.forEach(t => t.stop()); void x.ctx?.close();
    const b = await x.fin;
    chemin = await nouveauFichier('Enregistrement', '.webm');
    await fs().writeBytes(chemin, new Uint8Array(await b.arrayBuffer()));
    bilan({ taille: b.size, erreur: null });
  } catch (e) { chemin = null; bilan(null); toast('Vidéo non enregistrée', errText(e), 'error'); }
  finally { occupe = false; }
}
export const basculer = (): void => void (depuis ? arreter() : demarrer());

/** Témoin de la barre des tâches : visible tant que l'écran est filmé, un clic arrête. */
export async function initEnregistrement(open: (p: Path) => void): Promise<void> {
  ouvrir = open;
  const b = $('#rec');
  let t = 0;
  b.onclick = () => void arreter();
  const dessiner = () => { b.hidden = !depuis; if (depuis) $('span', b).textContent = horodate(Date.now() - depuis); };
  on('enregistrement', () => { clearInterval(t); dessiner(); if (depuis) t = window.setInterval(dessiner, 1000); });
  if (!inTauri()) return;
  const { listen } = await import('@tauri-apps/api/event');
  // Arrêté sans nous : écran verrouillé, disque plein, son absent.
  await listen<Fini>('lumen:enregistrement', e => bilan(e.payload));
}
