import { defineConfig } from '@playwright/test'
import path from 'node:path'
import { BACKEND_PORT, SITE_DIR, SITE_ORIGIN, SITE_PORT } from './sw/ports'

export default defineConfig({
  fullyParallel: false,
  workers: 1,
  globalSetup: require.resolve('./global-setup'),
  use: {
    trace: 'on-first-retry',
  },
  reporter: [['html', { open: 'never' }]],
  projects: [
    {
      name: 'dev',
      testDir: './tests',
      use: { baseURL: 'http://localhost:5174' },
    },
    {
      name: 'sw',
      testDir: './tests-sw',
      timeout: 60_000,
      use: { baseURL: SITE_ORIGIN, serviceWorkers: 'allow' },
    },
  ],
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
      port: 8092,
      env: { PORT: '8092' },
      reuseExistingServer: !process.env.CI,
    },
    {
      command: 'node frontdoor/serve.mjs',
      cwd: __dirname,
      port: 8090,
      env: { FRONTDOOR_PORT: '8090', FRONTDOOR_UPSTREAM_PORT: '8092' },
      reuseExistingServer: !process.env.CI,
    },
    {
      command: 'npm run dev:e2e',
      cwd: path.resolve(__dirname, '../frontend'),
      port: 5174,
      reuseExistingServer: !process.env.CI,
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
      port: SITE_PORT,
      env: {
        SW_SITE_DIR: SITE_DIR,
        SW_SITE_PORT: String(SITE_PORT),
        SW_BACKEND_PORT: String(BACKEND_PORT),
      },
      reuseExistingServer: false,
      timeout: 240_000,
    },
  ],
})
