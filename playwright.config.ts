import { defineConfig, devices } from '@playwright/test';

/** Tests de bout en bout du site (mode navigateur) : vraies pages, vrais clics, dans Chromium. */
export default defineConfig({
  testDir: 'e2e',
  fullyParallel: true,
  forbidOnly: !!process.env.CI,
  retries: process.env.CI ? 1 : 0,
  reporter: process.env.CI ? [['github'], ['list']] : 'list',
  use: { baseURL: 'http://localhost:4174', trace: 'off', locale: 'fr-FR', timezoneId: 'Europe/Paris', viewport: { width: 1280, height: 800 } },
  projects: [
    { name: 'chromium', testIgnore: /hors-ligne|mesures/, use: { ...devices['Desktop Chrome'], viewport: { width: 1280, height: 800 } } },
    // Mode hors ligne (service worker) et mesures de fluidité : seulement sur le site construit.
    { name: 'site-construit', testMatch: /hors-ligne|mesures/, use: { ...devices['Desktop Chrome'], viewport: { width: 1280, height: 800 }, baseURL: 'http://localhost:4175' } }
  ],
  webServer: [
    { command: 'npx vite --port 4174 --strictPort', url: 'http://localhost:4174', reuseExistingServer: !process.env.CI, timeout: 60_000 },
    { command: 'npx vite build --outDir dist-e2e && npx vite preview --outDir dist-e2e --port 4175 --strictPort', url: 'http://localhost:4175', reuseExistingServer: !process.env.CI, timeout: 120_000 }
  ]
});
