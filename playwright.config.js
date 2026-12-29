import { defineConfig, devices } from '@playwright/test';

// GitHub tests Chrome and Safari's engine. On your own PC it uses the Edge you already have.
const ci = !!process.env.CI;
const chrome = ci ? {} : { channel: 'msedge' };

export default defineConfig({
  testDir: 'screens',
  fullyParallel: true,
  forbidOnly: ci,
  retries: ci ? 1 : 0,
  timeout: 20_000,
  reporter: ci ? [['github'], ['list']] : 'list',
  use: { baseURL: 'http://localhost:5173', screenshot: 'only-on-failure', trace: 'on-first-retry' },
  projects: [
    { name: 'desktop', use: { ...devices['Desktop Chrome'], ...chrome } },
    { name: 'android', use: { ...devices['Pixel 7'], ...chrome } },
    ...(ci ? [
      { name: 'iphone', use: { ...devices['iPhone 14'] } },
      { name: 'mac-safari', use: { ...devices['Desktop Safari'] } },
    ] : []),
  ],
  webServer: { command: 'node dev-server.js', url: 'http://localhost:5173', reuseExistingServer: !ci },
});
