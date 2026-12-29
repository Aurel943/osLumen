/*
 * Lumen OS hors ligne (site seulement) : tous les fichiers du site sont mis en cache à l'installation, puis
 * servis même sans connexion. La page d'accueil est d'abord demandée au réseau (pour recevoir les nouvelles
 * versions), les fichiers versionnés (assets/…) viennent directement du cache. Les polices sont gardées
 * au premier chargement. Les données (fichiers, réglages) vivent déjà dans le navigateur.
 * Les requêtes des scripts modules portent un en-tête Origin : la recherche dans le cache ignore donc Vary.
 * Les deux constantes sont remplies au build (offline/plugin.mjs).
 */
const VERSION = __VERSION__;
const FILES = __FILES__;
const CACHE = 'lumen-' + VERSION;
const FONTS = 'lumen-polices';

self.addEventListener('install', e => {
  e.waitUntil(caches.open(CACHE).then(c => c.addAll(FILES)));
});

self.addEventListener('activate', e => {
  e.waitUntil((async () => {
    for (const k of await caches.keys()) if (k !== CACHE && k !== FONTS) await caches.delete(k);
    await self.clients.claim();
  })());
});

// La page demande d'utiliser tout de suite la nouvelle version (bouton « Recharger »).
self.addEventListener('message', e => { if (e.data === 'maj') self.skipWaiting(); });

self.addEventListener('fetch', e => {
  const r = e.request;
  if (r.method !== 'GET') return;
  const u = new URL(r.url);
  if (u.origin === 'https://fonts.googleapis.com' || u.origin === 'https://fonts.gstatic.com') {
    e.respondWith(caches.open(FONTS).then(async c => (await c.match(r)) || fetch(r).then(res => { if (res.ok || res.type === 'opaque') c.put(r, res.clone()); return res; })));
    return;
  }
  if (u.origin !== location.origin) return;
  if (r.mode === 'navigate') {
    // Hors ligne, chaque page est rendue telle qu'à l'installation, avec les fichiers qui vont avec. Celle du téléphone
    // (cadre de l'appli Téléphone) est une autre page que l'accueil.
    const page = u.pathname.endsWith('/telephone.html') ? './telephone.html' : './';
    e.respondWith(fetch(r).catch(async () => (await caches.match(page, { ignoreSearch: true, ignoreVary: true })) || Response.error()));
    return;
  }
  e.respondWith(caches.match(r, { ignoreSearch: u.pathname.includes('/assets/'), ignoreVary: true }).then(hit => hit || fetch(r).then(res => {
    if (res.ok && u.pathname.includes('/assets/')) { const copy = res.clone(); caches.open(CACHE).then(c => c.put(r, copy)); }
    return res;
  })));
});
