import { existsSync } from 'node:fs';
import { defineConfig, devices } from '@playwright/test';

const chrome = process.env.GESTURE_CHROME === '1' ||
  existsSync('/Applications/Google Chrome.app/Contents/MacOS/Google Chrome');
const desktop = { ...devices['Desktop Chrome'], viewport: { width: 1280, height: 720 }, deviceScaleFactor: 1 };
const port = Number(process.env.GESTURE_E2E_PORT ?? 4175);
if (!Number.isInteger(port) || port < 1024 || port > 65535) throw new Error('GESTURE_E2E_PORT must be 1024–65535');
const baseURL = 'http://localhost:' + port;
export default defineConfig({
  testDir: './apps/lab/e2e',
  timeout: 25_000,
  workers: 2,
  use: { baseURL, trace: 'retain-on-failure' },
  projects: [
    { name: 'chromium', use: desktop, testIgnore: '**/mobile.spec.ts' },
    ...(chrome ? [{ name: 'google-chrome', use: { ...desktop, channel: 'chrome' as const }, testIgnore: '**/mobile.spec.ts' }] : []),
    { name: 'mobile-dpr2', use: { ...devices['Pixel 7'], deviceScaleFactor: 2 }, testMatch: '**/mobile.spec.ts' },
  ],
  webServer: { command: 'npm run dev -- --bypass-lock --port ' + port, url: baseURL, reuseExistingServer: false },
});
