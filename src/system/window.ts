/** Fenêtre de Lumen OS : plein écran, mode shell et lancement avec la session (appli de bureau). */
import { inTauri } from '../core/env';
import { isSession } from './controls';

const win = async () => (await import('@tauri-apps/api/window')).getCurrentWindow();

export async function isFullscreen(): Promise<boolean> {
  if (inTauri()) return (await win()).isFullscreen();
  return !!document.fullscreenElement;
}

/** Navigateur : API Fullscreen (il faut un geste de l'utilisateur). Appli : la vraie fenêtre. */
export async function setFullscreen(on: boolean): Promise<void> {
  // Session Lumen OS : la fenêtre est déjà le bureau ; en plein écran, elle cacherait les autres applis.
  if (inTauri()) { if (!(await isSession())) await (await win()).setFullscreen(on); return; }
  if (on && !document.fullscreenElement) await document.documentElement.requestFullscreen?.();
  if (!on && document.fullscreenElement) await document.exitFullscreen();
}

export const toggleFullscreen = async (): Promise<void> => setFullscreen(!(await isFullscreen()));

/** Mode shell : plein écran sans bordure, comme un vrai bureau. */
export async function setShellMode(on: boolean): Promise<void> {
  if (!inTauri() || await isSession()) return;
  const w = await win();
  await w.setDecorations(!on);
  await w.setFullscreen(on);
}

/** Lancement automatique avec la session ; null dans un navigateur. */
export async function getAutostart(): Promise<boolean | null> {
  if (!inTauri()) return null;
  return (await import('@tauri-apps/plugin-autostart')).isEnabled().catch(() => null);
}
export async function setAutostart(on: boolean): Promise<void> {
  const a = await import('@tauri-apps/plugin-autostart');
  await (on ? a.enable() : a.disable());
}

/** Le raccourci global (Ctrl + Alt + Espace) a ramené la fenêtre : f est appelée. */
export async function onSummon(f: () => void): Promise<void> {
  if (!inTauri()) return;
  const { listen } = await import('@tauri-apps/api/event');
  await listen('lumen:summon', f);
}

/** Session Lumen OS : un clic sur le bureau reprend le focus clavier à une autre appli ouverte. */
export function focusOnClick(): void {
  if (!inTauri()) return;
  document.addEventListener('pointerdown', e => {
    // Clavier à l'écran : les lettres vont à l'appli où l'on écrit, qui doit garder le clavier.
    if ((e.target as Element).closest?.('#kbdx')) return;
    if (!document.hasFocus()) win().then(w => w.setFocus()).catch(() => {});
  }, true);
}
