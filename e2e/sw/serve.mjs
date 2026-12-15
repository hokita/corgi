import { execFileSync, spawn } from 'node:child_process'
import { mkdirSync, readFileSync, rmSync, symlinkSync, writeFileSync } from 'node:fs'
import path from 'node:path'
import { fileURLToPath } from 'node:url'

const here = path.dirname(fileURLToPath(import.meta.url))
const repo = path.resolve(here, '../..')
const frontend = path.join(repo, 'frontend')
const SITE_DIR = process.env.SW_SITE_DIR
const SITE_PORT = Number(process.env.SW_SITE_PORT)
const BACKEND_PORT = Number(process.env.SW_BACKEND_PORT)
const BUILDS = ['a', 'b']

rmSync(SITE_DIR, { recursive: true, force: true })
mkdirSync(SITE_DIR, { recursive: true })

for (const build of BUILDS) {
  execFileSync(
    path.join(frontend, 'node_modules/.bin/vite'),
    ['build', '--mode', 'e2e', '--outDir', path.join(SITE_DIR, build), '--emptyOutDir'],
    {
      cwd: frontend,
      stdio: 'inherit',
      env: {
        ...process.env,
        CORGI_BUILD_ID: `sw-${build}`,
        VITE_API_URL: `http://localhost:${BACKEND_PORT}`,
      },
    }
  )
}

symlinkSync(BUILDS[0], path.join(SITE_DIR, 'current'))

const hosting = JSON.parse(readFileSync(path.join(repo, 'firebase.json'), 'utf8')).hosting
writeFileSync(
  path.join(SITE_DIR, 'firebase.json'),
  JSON.stringify({
    hosting: { public: 'current', rewrites: hosting.rewrites, headers: hosting.headers ?? [] },
    emulators: {
      hosting: { host: '127.0.0.1', port: SITE_PORT },
      hub: { port: 4410 },
      logging: { port: 4510 },
      ui: { enabled: false },
    },
  })
)

const emulator = spawn(
  path.join(here, '../node_modules/.bin/firebase'),
  [
    'emulators:start',
    '--config',
    'firebase.json',
    '--project',
    'demo-corgi-e2e',
    '--only',
    'hosting',
  ],
  { cwd: SITE_DIR, stdio: 'inherit' }
)
for (const signal of ['SIGINT', 'SIGTERM']) process.on(signal, () => emulator.kill(signal))
emulator.on('exit', (code) => process.exit(code ?? 0))
