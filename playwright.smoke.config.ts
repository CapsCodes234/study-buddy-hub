import { defineConfig } from '@playwright/test';

/**
 * Browser checks with made-up records, for CI and local use.
 *
 * They run the production build against an in-memory backend (smoke/backend.ts). They need no
 * database, account or secret, and the build they test cannot reach the hosted project.
 * Checks against a real backend live in e2e/ and use playwright.config.ts.
 */
const origin = 'http://127.0.0.1:4173';

export default defineConfig({
  testDir: 'smoke',
  workers: 2,
  fullyParallel: true,
  forbidOnly: !!process.env.CI,
  timeout: 60_000,
  expect: { timeout: 10_000 },
  reporter: process.env.CI ? [['list'], ['github']] : 'line',
  use: {
    baseURL: origin,
    // An installed browser, so nothing has to be downloaded. On Windows, set SBH_BROWSER=msedge.
    channel: process.env.SBH_BROWSER || 'chrome',
    viewport: { width: 1280, height: 800 },
    actionTimeout: 10_000,
    serviceWorkers: 'block',
    trace: 'off',
    video: 'off',
    screenshot: 'off',
  },
  webServer: {
    command: 'npm run build -- --outDir dist/smoke && npm run preview -- --outDir dist/smoke --host 127.0.0.1 --port 4173 --strictPort',
    env: { VITE_SUPABASE_URL: 'http://127.0.0.1:54399', VITE_SUPABASE_PUBLISHABLE_KEY: 'fixture' },
    url: origin,
    timeout: 180_000,
    reuseExistingServer: false,
  },
});
