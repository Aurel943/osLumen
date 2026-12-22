/**
 * Écrans supplémentaires de la session Lumen OS : seulement le fond d'écran choisi dans Paramètres,
 * mis à jour quand il change (événement « lumen:fond » envoyé par la fenêtre principale).
 */
import { initConfigFile } from './core/config';
import { S, loadSettings, wallURL } from './settings/state';

const paint = (i: number) => { document.body.style.backgroundImage = wallURL(i); };

await initConfigFile().catch(() => { /* réglages illisibles : fond par défaut */ });
loadSettings();
paint(S.wall);
const { listen } = await import('@tauri-apps/api/event');
await listen<number>('lumen:fond', e => paint(e.payload));
document.addEventListener('contextmenu', e => e.preventDefault());
