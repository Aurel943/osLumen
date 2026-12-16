import { defineConfig } from 'vitest/config';

export default defineConfig({
  // Chemins relatifs : le build marche aussi bien sur GitHub Pages (/osLumen/) qu'en local.
  base: './',
  build: { outDir: 'dist', target: 'es2022' },
  test: { include: ['src/**/*.test.ts'] }
});
