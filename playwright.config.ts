import { defineConfig } from '@playwright/test';

export default defineConfig({
  testDir: './e2e',
  fullyParallel: false,
  workers: 1,
  retries: process.env.CI ? 1 : 0,
  timeout: 60_000,
  expect: {
    timeout: 15_000,
  },
  reporter: process.env.CI ? [['github'], ['html', { open: 'never' }]] : 'list',
  use: {
    ...(process.env.CI ? {} : { channel: 'chrome' }),
    headless: true,
    screenshot: 'only-on-failure',
    trace: 'retain-on-failure',
  },
});
