import '@xterm/xterm/css/xterm.css';
import { Terminal } from '@xterm/xterm';
import { FitAddon } from '@xterm/addon-fit';
import { Channel, invoke } from '@tauri-apps/api/core';
import type { Win } from '../../wm/wm';

type PtyEvent = { t: 'data'; d: number[] } | { t: 'exit' };

/** Appli de bureau : le vrai shell de l'ordinateur, dans un pseudo-terminal (bash, zsh, PowerShell…). */
export async function initPty(w: Win): Promise<void> {
  w.body.innerHTML = '<div class="xt"></div>';
  const host = w.body.firstElementChild as HTMLElement;
  const term = new Terminal({
    fontFamily: 'ui-monospace, "Cascadia Mono", Menlo, Consolas, monospace',
    fontSize: 14,
    cursorBlink: true,
    allowProposedApi: false,
    theme: { background: '#14161a', foreground: '#d7dde4', cursor: '#7ee0b5', selectionBackground: '#3a4250' }
  });
  const fit = new FitAddon();
  term.loadAddon(fit);
  term.open(host);
  fit.fit();

  const dec = new TextDecoder();
  let id: number | null = null, ended = false;
  const tuer = (n: number | null): void => { if (n !== null) invoke('pty_kill', { id: n }).catch(() => {}); };
  const ch = new Channel<PtyEvent>();
  ch.onmessage = m => {
    if (w.ferme) return;
    if (m.t === 'data') term.write(dec.decode(new Uint8Array(m.d), { stream: true }));
    else { ended = true; term.write('\r\n\x1b[90m[Session terminée — fermez la fenêtre ou appuyez sur Entrée pour relancer]\x1b[0m\r\n'); }
  };
  const start = async () => {
    ended = false;
    // Relancé : le shell d'avant rend ce qu'il tenait encore.
    tuer(id); id = null;
    try {
      const n = await invoke<number>('pty_spawn', { cols: term.cols, rows: term.rows, onEvent: ch });
      // Fenêtre fermée pendant le lancement : sans ça, ce shell tournerait jusqu'à la fin de la session.
      if (w.ferme) tuer(n); else id = n;
    } catch (e) {
      if (!w.ferme) term.write('\x1b[31mImpossible de lancer le shell : ' + String(e) + '\x1b[0m\r\n');
    }
  };
  term.onData(d => {
    if (ended) { if (d === '\r') { term.reset(); void start(); } return; }
    if (id !== null) invoke('pty_write', { id, data: d }).catch(() => { /* shell fermé */ });
  });
  term.onResize(({ cols, rows }) => { if (id !== null) invoke('pty_resize', { id, cols, rows }).catch(() => { /* shell fermé */ }); });
  // La fenêtre change de taille (glisser, agrandir, ancrer) : on recalcule les colonnes.
  const ro = new ResizeObserver(() => { try { fit.fit(); } catch { /* fenêtre réduite */ } });
  ro.observe(host);
  w.onclose = () => { ro.disconnect(); tuer(id); term.dispose(); };
  w.el.addEventListener('mousedown', () => setTimeout(() => term.focus(), 0));
  await start();
  if (!w.ferme) term.focus();
}
