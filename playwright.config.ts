import { existsSync } from 'node:fs';
import { defineConfig, devices } from '@playwright/test';

if (existsSync('.env.local')) process.loadEnvFile('.env.local');
const CI = Boolean(process.env['CI']);
const web = process.env['WEB_URL'] ?? 'http://localhost:3000';
const portal = process.env['PORTAL_URL'] ?? 'http://localhost:3001';

/** Runs the built apps against a seeded database: npm run build && npm run db:reset && npm run e2e */
export default defineConfig({
  testDir: 'e2e',
  fullyParallel: false,
  workers: 1,
  retries: CI ? 1 : 0,
  timeout: 60_000,
  expect: { timeout: 10_000 },
  reporter: CI ? [['github'], ['html', { open: 'never' }]] : 'list',
  use: {
    trace: 'retain-on-failure',
    screenshot: 'only-on-failure',
    timezoneId: 'Australia/Sydney',
    locale: 'en-AU',
  },
  projects: [{ name: 'chromium', use: { ...devices['Desktop Chrome'] } }],
  webServer: [
    {
      command: 'node infra/docker/dev-idp/server.mjs',
      url: 'http://localhost:4400/.well-known/openid-configuration',
      reuseExistingServer: !CI,
    },
    {
      command: 'node --enable-source-maps apps/api/dist/main.js',
      url: 'http://localhost:4000/health/ready',
      reuseExistingServer: !CI,
    },
    { command: 'npx next start apps/web -p 3000', url: `${web}/login`, reuseExistingServer: !CI },
    {
      command: 'npx next start apps/portal -p 3001',
      url: `${portal}/login`,
      reuseExistingServer: !CI,
    },
  ],
});
