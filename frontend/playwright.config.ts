import { defineConfig, devices } from '@playwright/test';

export default defineConfig({
  testDir: './e2e',
  fullyParallel: false,
  forbidOnly: !!process.env.CI,
  retries: 0,
  reporter: 'list',
  use: {
    baseURL: 'http://127.0.0.1:5176',
    trace: 'retain-on-failure',
    ...devices['Pixel 7'],
    defaultBrowserType: 'chromium',
  },
  projects: [{ name: 'chromium', use: { browserName: 'chromium', channel: 'chrome' } }],
  webServer: {
    command: 'python3 -m http.server 5176 --bind 127.0.0.1 --directory ../www',
    url: 'http://127.0.0.1:5176',
    reuseExistingServer: true,
    timeout: 30000,
  },
});
