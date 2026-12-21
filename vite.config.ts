import { defineConfig } from 'vitest/config';

export default defineConfig({
  // Chemins relatifs : le build marche aussi bien sur GitHub Pages (/osLumen/) qu'en local.
  base: './',
  // Tauri lance ce serveur en développement et attend ce port précis.
  server: { port: 5173, strictPort: true },
  clearScreen: false,
  // barre.html : barre d'adresse des fenêtres du Navigateur ; fond.html : fond des écrans supplémentaires (appli de bureau).
  build: { outDir: 'dist', target: 'es2022', rollupOptions: { input: { index: 'index.html', barre: 'barre.html', fond: 'fond.html' } } },
  test: { include: ['src/**/*.test.ts'] }
});
