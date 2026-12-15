import { defineConfig } from '@playwright/test'
import path from 'node:path'
import { BACKEND_PORT, SITE_DIR, SITE_ORIGIN, SITE_PORT } from './sw/ports'

export default defineConfig({
  testDir: './tests-sw',
  fullyParallel: false,
  workers: 1,
  timeout: 60_000,
  globalSetup: require.resolve('./global-setup'),
  use: {
    baseURL: SITE_ORIGIN,
    trace: 'on-first-retry',
    serviceWorkers: 'allow',
  },
  reporter: [['html', { open: 'never', outputFolder: 'playwright-report-sw' }]],
  webServer: [
    {
      command: `${path.resolve(__dirname, 'node_modules/.bin/firebase')} emulators:start --project demo-corgi-e2e --only auth,firestore`,
      cwd: path.resolve(__dirname, '..'),
      port: 8081,
      reuseExistingServer: !process.env.CI,
      timeout: 60_000,
    },
    {
      command: 'npm run start:e2e',
      cwd: path.resolve(__dirname, '../backend'),
      port: BACKEND_PORT,
      env: { PORT: String(BACKEND_PORT), FRONTEND_URL: SITE_ORIGIN },
      reuseExistingServer: false,
    },
    {
      command: 'node sw/serve.mjs',
      cwd: __dirname,
      env: {
        SW_SITE_DIR: SITE_DIR,
        SW_SITE_PORT: String(SITE_PORT),
        SW_BACKEND_PORT: String(BACKEND_PORT),
      },
      port: SITE_PORT,
      reuseExistingServer: false,
      timeout: 240_000,
    },
  ],
})
