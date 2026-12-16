import { defineConfig } from 'vitest/config';

export default defineConfig({
  // Chemins relatifs : le build marche aussi bien sur GitHub Pages (/osLumen/) qu'en local.
  base: './',
  // Tauri lance ce serveur en développement et attend ce port précis.
  server: { port: 5173, strictPort: true },
  clearScreen: false,
  build: { outDir: 'dist', target: 'es2022' },
  test: { include: ['src/**/*.test.ts'] }
});
