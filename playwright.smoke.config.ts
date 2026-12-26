import { defineConfig } from '@playwright/test';
import { api, site } from './smoke/backend';

/**
 * Browser checks with made-up records, for CI and local use.
 *
 * They run the production build against an in-memory backend (smoke/backend.ts). They need no
 * database, account or secret, and the build they test cannot reach the hosted project.
 * With SBH_SMOKE_SITE they test a deployed site instead of a new build.
 * Checks against a real backend live in e2e/ and use playwright.config.ts.
 */
export default defineConfig({
  testDir: 'smoke',
  workers: 2,
  fullyParallel: true,
  forbidOnly: !!process.env.CI,
  timeout: 60_000,
  expect: { timeout: 10_000 },
  reporter: process.env.CI ? [['list'], ['github']] : 'line',
  use: {
    baseURL: site,
    // An installed browser, so nothing has to be downloaded. On Windows, set SBH_BROWSER=msedge.
    channel: process.env.SBH_BROWSER || 'chrome',
    viewport: { width: 1280, height: 800 },
    actionTimeout: 10_000,
    serviceWorkers: 'block',
    trace: 'off',
    video: 'off',
    screenshot: 'off',
  },
  webServer: process.env.SBH_SMOKE_SITE ? undefined : {
    command: 'npm run build -- --outDir dist/smoke && npm run preview -- --outDir dist/smoke --host 127.0.0.1 --port 4173 --strictPort',
    env: { VITE_SUPABASE_URL: api, VITE_SUPABASE_PUBLISHABLE_KEY: 'fixture' },
    url: site,
    timeout: 180_000,
    reuseExistingServer: false,
  },
});
