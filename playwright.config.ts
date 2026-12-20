import { defineConfig } from '@playwright/test';

export default defineConfig({
  testDir: 'e2e',
  workers: 1,
  timeout: 300000,
  expect: {timeout: 30000},
  reporter: 'line',
  use: {
    baseURL: process.env.SBH_TEST_ORIGIN || 'http://127.0.0.1:8080',
    channel: process.env.SBH_BROWSER || undefined,
    headless: true,
    actionTimeout: 30000,
    trace: 'off',
    video: 'off',
    screenshot: 'off',
  },
});
