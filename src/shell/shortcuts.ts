import { $ } from '../core/dom';
import { close, curDesk, deskWins, getActive, isMin, minimize, openApp, restore, showLayouts, snapKey, switchDesk } from '../wm/wm';
import { toggleTaskView } from './taskview';
import { toggleClipboard } from './clipboard';
import { togglePanel } from './panels';
import { lock } from './session';
import { toggleFullscreen, onSummon } from '../system/window';
import { screenshot } from '../system/screenshot';
import { openFile } from '../apps/openFile';

type Action = () => void;

/** Raccourcis clavier de Lumen OS (affichés dans À propos). Ctrl + Alt + touche, plus F11. */
export const SHORTCUTS: [string, string, string, Action][] = [
  [' ', 'Ctrl + Alt + Espace', 'Menu Démarrer (partout, dans Lumen OS installé)', () => togglePanel('menu')],
  ['t', 'Ctrl + Alt + T', 'Terminal', () => openApp('term')],
  ['e', 'Ctrl + Alt + E', 'Fichiers', () => openApp('files')],
  ['m', 'Ctrl + Alt + M', 'Moniteur système', () => openApp('monitor')],
  ['d', 'Ctrl + Alt + D', 'Afficher le bureau', () => deskWins().forEach(minimize)],
  ['w', 'Ctrl + Alt + W', 'Fermer la fenêtre active', () => { const a = getActive(); a && close(a); }],
  ['arrowleft', 'Ctrl + Alt + ←', 'Ancrer à gauche (moitié, ou quart depuis un quart)', () => snapKey('left')],
  ['arrowright', 'Ctrl + Alt + →', 'Ancrer à droite (moitié, ou quart depuis un quart)', () => snapKey('right')],
  ['arrowup', 'Ctrl + Alt + ↑', 'Agrandir, ou quart du haut depuis une moitié', () => snapKey('up')],
  ['arrowdown', 'Ctrl + Alt + ↓', 'Restaurer, quart du bas depuis une moitié, ou réduire', () => snapKey('down')],
  ['z', 'Ctrl + Alt + Z', 'Dispositions de la fenêtre active', () => { const a = getActive(); a && !isMin(a) && showLayouts(a); }],
  ['tab', 'Ctrl + Alt + Tab', 'Vue des tâches et bureaux virtuels', () => toggleTaskView()],
  ['pageup', 'Ctrl + Alt + Page préc.', 'Bureau virtuel précédent', () => switchDesk(curDesk() - 1)],
  ['pagedown', 'Ctrl + Alt + Page suiv.', 'Bureau virtuel suivant', () => switchDesk(curDesk() + 1)],
  ['g', 'Ctrl + Alt + G', 'Widgets (météo, agenda, note rapide)', () => togglePanel('wdg')],
  ['v', 'Ctrl + Alt + V', 'Historique du presse-papiers', () => toggleClipboard()],
  ['l', 'Ctrl + Alt + L', 'Verrouiller', lock]
];

/** Traite un raccourci ; renvoie vrai s'il a été reconnu. Appelée par la session, écran déverrouillé. */
export function handleShortcut(e: KeyboardEvent): boolean {
  if (e.key === 'PrintScreen') { e.preventDefault(); screenshot(openFile); return true; }
  if (e.key === 'F11') { e.preventDefault(); toggleFullscreen().catch(() => { /* refusé par le navigateur */ }); return true; }
  // AltGr (Ctrl + Alt sur les claviers français) sert à taper €, @, # : jamais un raccourci.
  if (!(e.ctrlKey && e.altKey) || e.shiftKey || e.metaKey || e.getModifierState?.('AltGraph')) return false;
  const k = e.key.toLowerCase(), s = SHORTCUTS.find(x => x[0] === k || (x[0] === ' ' && e.code === 'Space'));
  if (!s) return false;
  e.preventDefault(); s[3]();
  return true;
}

export function initShortcuts(): void {
  // Raccourci global de l'appli de bureau : la fenêtre revient au premier plan, menu Démarrer ouvert.
  onSummon(() => {
    if (!$('#lock').classList.contains('up')) return;
    const a = getActive(); if (a && a.el.classList.contains('min')) restore(a);
    if ($('#menu').hidden) togglePanel('menu');
  });
}
