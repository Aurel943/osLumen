/**
 * Site : Lumen OS s'installe comme une appli et marche hors ligne (service worker dist/sw.js).
 * Une nouvelle version publiée est signalée par une notification ; « Recharger » l'utilise tout de suite.
 * Rien dans l'appli de bureau (ses fichiers sont déjà sur l'ordinateur) ni en développement.
 */
import { inTauri } from '../core/env';
import { toast } from '../shell/toast';

type InstallPrompt = Event & { prompt(): Promise<void>; userChoice: Promise<{ outcome: string }> };
let deferred: InstallPrompt | null = null;

/** Le navigateur propose d'installer Lumen OS comme une appli (bouton dans Paramètres). */
export const canInstall = (): boolean => !!deferred;
export async function installSite(): Promise<boolean> {
  const d = deferred; if (!d) return false;
  deferred = null;
  await d.prompt();
  return (await d.userChoice).outcome === 'accepted';
}

export function initOffline(): void {
  if (inTauri() || !import.meta.env.PROD || !('serviceWorker' in navigator)) return;
  addEventListener('beforeinstallprompt', e => { e.preventDefault(); deferred = e as InstallPrompt; });
  const hadController = !!navigator.serviceWorker.controller;
  navigator.serviceWorker.register('./sw.js').then(reg => {
    reg.addEventListener('updatefound', () => {
      const w = reg.installing; if (!w) return;
      w.addEventListener('statechange', () => {
        // Première installation : rien à dire. Ensuite : une nouvelle version attend.
        if (w.state === 'installed' && hadController) {
          toast('Nouvelle version de Lumen OS', 'Cliquez pour recharger et l’utiliser.', 'notif', () => w.postMessage('maj'));
        }
      });
    });
  }).catch(() => { /* navigation privée ou stockage refusé : pas de mode hors ligne */ });
  let reloading = false;
  navigator.serviceWorker.addEventListener('controllerchange', () => { if (hadController && !reloading) { reloading = true; location.reload(); } });
}
