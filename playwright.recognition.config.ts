import { defineConfig } from '@playwright/test';
import base from './playwright.config';

// Run after the final production build. This suite deliberately uses preview.
export default defineConfig({
  ...base,
  testMatch: '**/recognition-polygon.spec.ts',
  outputDir: './artifacts/recognition-tests/results',
  reporter: [['list'], ['html', { open: 'never', outputFolder: 'artifacts/recognition-tests/report' }]],
  use: { ...base.use, baseURL: 'http://127.0.0.1:4173' },
  webServer: {
    command: 'npm.cmd run preview -- --host 127.0.0.1 --port 4173',
    url: 'http://127.0.0.1:4173',
    reuseExistingServer: !process.env.CI,
    timeout: 60_000,
  },
});
