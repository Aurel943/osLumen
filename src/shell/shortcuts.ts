import { $ } from '../core/dom';
import { inTauri } from '../core/env';
import { close, curDesk, getActive, isMin, layoutsAt, openApp, restore, showLayouts, snapKey, switchDesk } from '../wm/wm';
import { TOPS, echelle, extAction, extHere, extSnap, extSnapKey, type ExtWin } from '../system/extwin';
import { cancel, commit, step } from './switcher';
import { showDesktop } from './taskbar';
import { toggleTaskView } from './taskview';
import { toggleClipboard } from './clipboard';
import { togglePanel } from './panels';
import { lock } from './session';
import { toggleFullscreen, onSummon } from '../system/window';
import { basculer } from '../system/enregistrement';
import { screenshot, type Quoi } from '../system/screenshot';
import { toggleEmojis } from './emojis';
import { toggleClavier } from './clavier';
import { openFile } from '../apps/openFile';
import { parTouche, recevoir, type Raccourci } from './raccourcis';

type Action = () => void;
type Sens = 'left' | 'right' | 'up' | 'down';

/** Fenêtre d'une autre appli qui a le clavier (session Lumen OS), quand un raccourci arrive. */
let ext: ExtWin | undefined;
const ancrer = (d: Sens): void => { if (ext) extSnapKey(ext.id, d); else snapKey(d); };
function fermer(): void { if (ext) { extAction(ext, 'close'); return; } const a = getActive(); if (a) close(a); }
function dispositions(): void {
  const a = getActive(), e = ext;
  if (e) { const k = echelle(); layoutsAt((e.x + e.w / 2) / k, e.y / k + 40, z => extSnap(e, z)); void saisir(); }
  else if (a && !isMin(a)) showLayouts(a);
}
/** Donne le clavier à Lumen OS (menu ouvert depuis une autre appli). */
const saisir = async (): Promise<void> => (await import('@tauri-apps/api/window')).getCurrentWindow().setFocus().catch(() => {});

/** Capture ; l'autre appli qui avait le clavier le retrouve ensuite. */
function capturer(q: Quoi): void { const e = ext; void screenshot(openFile, q).then(() => { if (e && q !== 'tout') extAction(e, 'activate'); }); }

/** Ce que fait chaque raccourci ; leurs touches sont dans raccourcis.ts. */
const ACTIONS: Record<Raccourci, Action> = {
  menu: () => togglePanel('menu'), assistant: () => openApp('assistant', ''), term: () => openApp('term'), files: () => openApp('files'), monitor: () => openApp('monitor'),
  bureau: () => showDesktop(), fermer, gauche: () => ancrer('left'), droite: () => ancrer('right'), haut: () => ancrer('up'), bas: () => ancrer('down'), dispositions,
  taches: () => toggleTaskView(), avant: () => switchDesk(curDesk() - 1), apres: () => switchDesk(curDesk() + 1), widgets: () => togglePanel('wdg'),
  capture: () => capturer('choix'), historique: () => openApp('historique'), emojis: () => toggleEmojis(ext && !ext.label ? ext.id : 0), clavier: () => toggleClavier(),
  clip: () => toggleClipboard(ext && !ext.label ? ext.id : 0), filmer: basculer, verrouiller: lock
};

/** Traite un raccourci ; renvoie vrai s'il a été reconnu. Appelée par la session, écran déverrouillé. */
export function handleShortcut(e: KeyboardEvent): boolean {
  if (e.key === 'PrintScreen') { e.preventDefault(); capturer(e.shiftKey ? 'choix' : e.altKey ? 'fenetre' : 'tout'); return true; }
  if (e.key === 'F11') { e.preventDefault(); toggleFullscreen().catch(() => { /* refusé par le navigateur */ }); return true; }
  // AltGr (Ctrl + Alt sur les claviers français) sert à taper €, @, # : jamais un raccourci.
  if (!(e.ctrlKey && e.altKey) || e.shiftKey || e.metaKey || e.getModifierState?.('AltGraph')) return false;
  const r = parTouche(e.code === 'Space' ? ' ' : e.key.toLowerCase());
  if (!r) return false;
  e.preventDefault(); ACTIONS[r]();
  return true;
}

/** Panneaux et vues qui prennent le clavier : à leur fermeture, il revient à l'appli d'où venait le raccourci. */
const RETOUR = '.panel:not([hidden]),#tview,.snapfly,#clipp,#emo';
function rendre(e: ExtWin): void {
  const t = setInterval(() => {
    if (document.querySelector(RETOUR)) return;
    clearInterval(t);
    if (!getActive() && document.hasFocus() && TOPS.some(w => w.id === e.id && !w.hidden)) extAction(e, 'activate');
  }, 150);
}

/** Touche prise par Lumen OS dans toute la session (bureau_x.rs) : « super », « super+e », « ctrl+alt+t », « alt+tab »… */
export function toucheSysteme(t: string, id: number): void {
  ext = TOPS.find(w => w.id === id);
  try {
    if (t === 'alt+tab' || t === 'alt+maj+tab' || t === 'alt+arrowright' || t === 'alt+arrowleft') return step(t !== 'alt+tab' && t !== 'alt+arrowright');
    if (t === 'alt+fin' || t === 'alt+enter') return commit();
    if (t === 'alt+escape') return cancel();
    if (t === 'alt+f4') return fermer();
    if (t.endsWith('printscreen')) return capturer(t === 'printscreen' ? 'tout' : t.startsWith('maj') ? 'choix' : 'fenetre');
    if (t.startsWith('media')) return void lecture(t);
    const m = /^(?:super|ctrl\+alt)\+(.+)$/.exec(t), k = m?.[1] === 'space' ? ' ' : m?.[1];
    if (k && recevoir(k)) return;
    const r = t === 'super' ? 'menu' : parTouche(k ?? ''), f = r && ACTIONS[r];
    if (!f) return;
    const vues = document.querySelectorAll(RETOUR).length;
    f();
    if (document.querySelectorAll(RETOUR).length > vues) { void saisir(); if (ext) rendre(ext); }
  } finally { ext = undefined; }
}
/** Touche de lecture : le lecteur en cours, quelle que soit l'appli ; à défaut, le son ou la vidéo ouverts dans Lumen. */
async function lecture(t: string): Promise<void> {
  const { invoke } = await import('@tauri-apps/api/core');
  if (await invoke<boolean>('media_touche', { touche: t }).catch(() => false)) return;
  const m = document.querySelector<HTMLMediaElement>('.win video,.win audio'); if (!m) return;
  if (t === 'mediaplay' && m.paused) void m.play().catch(() => {}); else if (t !== 'medianext' && t !== 'mediaprev') m.pause();
}

export function initShortcuts(): void {
  if (inTauri()) void import('@tauri-apps/api/event').then(({ listen }) => listen<{ touche: string; ext: number }>('lumen:touche', e => {
    if (extHere() && $('#lock').classList.contains('up')) toucheSysteme(e.payload.touche, e.payload.ext);
  }));
  // Raccourci global de l'appli de bureau : la fenêtre revient au premier plan, menu Démarrer ouvert.
  onSummon(() => {
    if (!$('#lock').classList.contains('up')) return;
    const a = getActive(); if (a && a.el.classList.contains('min')) restore(a);
    if ($('#menu').hidden) togglePanel('menu');
  });
}
