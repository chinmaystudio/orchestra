import { defineConfig } from '@playwright/test';
import path from 'node:path';

const base = new URL(process.env.ORCHESTRA_QA_WEB ?? 'http://127.0.0.1:5173');
if (!['http:', 'https:'].includes(base.protocol) || !['localhost','127.0.0.1','[::1]'].includes(base.hostname) || base.username || base.password || base.search || base.hash || base.pathname !== '/') {
  throw new Error('UI QA requires a clean loopback origin and disposable synthetic fixtures.');
}
export default defineConfig({
  webServer: process.env.CI ? { command:'corepack pnpm --filter @orchestra/web dev --host 127.0.0.1 --port '+(base.port || '5173'), cwd:path.resolve('.'), url:base.href, reuseExistingServer:false, timeout:120000 } : undefined,
  testDir: '.', testMatch: '**/*.spec.ts', workers: 1, retries: 0,
  forbidOnly: true, timeout: 30_000, expect: { timeout: 7000 }, reporter: 'list',
  outputDir: path.resolve('tests/.artifacts/playwright'),
  use: { baseURL: base.href, browserName: 'chromium', channel: process.env.ORCHESTRA_QA_BROWSER === 'chrome' ? 'chrome' : undefined,
    acceptDownloads: false, viewport: {width:1333,height:887}, deviceScaleFactor: 1,
    serviceWorkers:'block', locale:'en-GB', timezoneId:'UTC', reducedMotion:'reduce', trace:'off', screenshot:'only-on-failure' },
});