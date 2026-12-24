/**
 * Écrans supplémentaires de la session Lumen OS : seulement le fond d'écran choisi dans Paramètres,
 * mis à jour quand il change (événement « lumen:fond » envoyé par la fenêtre principale).
 */
import { initConfigFile } from './core/config';
import { S, loadSettings } from './settings/state';
import { chargerFond, fondCSS } from './settings/image';

const paint = async (i: number) => { if (i < 0) await chargerFond(); document.body.style.backgroundImage = fondCSS(i); };

await initConfigFile().catch(() => { /* réglages illisibles : fond par défaut */ });
loadSettings();
await paint(S.wall);
const { listen } = await import('@tauri-apps/api/event');
await listen<number>('lumen:fond', e => void paint(e.payload));
document.addEventListener('contextmenu', e => e.preventDefault());
