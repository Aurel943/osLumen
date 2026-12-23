/**
 * Fenêtres qui ne sont pas dessinées par Lumen (session Linux) : elles reçoivent les couleurs, le contraste et la
 * taille choisis dans Paramètres. Ici aussi, la taille automatique de l'affichage d'après la définition de l'écran.
 */
import { inTauri } from '../core/env';
import { isSession, setZoom } from './controls';

/** Taille automatique (%) : un écran très fin (Retina, 4K) est agrandi, les autres restent à 100 %. */
export const autoZoom = (w: number, h: number): number => (Math.min(w, h) >= 1600 ? 200 : 100);

/** Zoom de la page une fois l'échelle entière (×2 dès 200 %) appliquée par le système : 250 % = ×2 puis 1,25. */
export const restZoom = (z: number): number => z / 100 / Math.max(1, Math.floor(z / 100));

let auto = 100, session = false;
export const inDress = (): boolean => session;
/** Taille réellement appliquée (%) : celle choisie, ou l'automatique (0). */
export const realZoom = (z: number): number => z || auto;

let sent = '', timer = 0;
/** Habille les autres fenêtres ; sans effet hors de la session, ni si rien n'a changé. */
export function dress(sombre: boolean, accent: string, taille: number, contraste: boolean): void {
  if (!session) return;
  const args = { sombre, accent, taille, contraste }, key = JSON.stringify(args);
  if (key === sent) return;
  sent = key;
  clearTimeout(timer);
  timer = window.setTimeout(() => {
    import('@tauri-apps/api/core').then(m => m.invoke('habiller', args)).then(() => setZoom(restZoom(taille))).catch(e => { console.error('Habillage des fenêtres :', e); });
  }, 200);
}

/** Session Lumen OS : mesure l'écran, puis à chaque changement de définition ; change est appelée quand la taille en dépend. */
export async function initDress(change: () => void): Promise<void> {
  if (!inTauri() || !(await isSession())) return;
  session = true;
  const { currentMonitor } = await import('@tauri-apps/api/window');
  const measure = async () => {
    const m = await currentMonitor().catch(() => null);
    if (m) auto = autoZoom(m.size.width, m.size.height);
    change();
  };
  await measure();
  let t = 0;
  addEventListener('resize', () => { clearTimeout(t); t = window.setTimeout(() => void measure(), 400); });
}
