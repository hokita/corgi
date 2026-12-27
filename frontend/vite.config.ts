import { defineConfig } from 'vite'
import react from '@vitejs/plugin-react'
import tailwindcss from '@tailwindcss/vite'
import { VitePWA } from 'vite-plugin-pwa'
import { execSync } from 'node:child_process'
import { fileURLToPath } from 'node:url'

function buildId(): string {
  if (process.env.CORGI_BUILD_ID) return process.env.CORGI_BUILD_ID
  try {
    return execSync('git rev-parse --short HEAD', { stdio: ['ignore', 'pipe', 'ignore'] })
      .toString()
      .trim()
  } catch {
    return 'dev'
  }
}

const WITHOUT_MATH = fileURLToPath(
  new URL('./src/components/genui/openui/rehypeWithoutMath.ts', import.meta.url)
)

const SHARED_UI = fileURLToPath(new URL('../backend/src/ui/shared', import.meta.url))

const OPENUI_ONLY_MODULES = [
  '/node_modules/@openuidev/',
  '/node_modules/lucide-react/',
  WITHOUT_MATH,
]

const A2UI_ONLY_MODULES = [
  '/node_modules/@a2ui/',
  '/node_modules/@preact/signals-core/',
  '/src/components/genui/a2ui/',
]

interface Chunk {
  name: string
  moduleIds: readonly string[]
}

function onlyFrom(chunk: Chunk, modules: readonly string[]): boolean {
  return chunk.moduleIds.every((id) => modules.some((path) => id.includes(path)))
}

function openUiChunk(chunk: Chunk): boolean {
  return chunk.name === 'OpenUiProgram' || onlyFrom(chunk, OPENUI_ONLY_MODULES)
}

function a2uiChunk(chunk: Chunk): boolean {
  return chunk.name === 'A2uiSurfaceView' || onlyFrom(chunk, A2UI_ONLY_MODULES)
}

function chunkFileName(chunk: Chunk): string {
  if (openUiChunk(chunk)) return 'assets/openui/[name]-[hash].js'
  if (a2uiChunk(chunk)) return 'assets/a2ui/[name]-[hash].js'
  return 'assets/[name]-[hash].js'
}

export default defineConfig({
  resolve: {
    alias: {
      'rehype-katex': WITHOUT_MATH,
      '@shared-ui': SHARED_UI,
    },
    dedupe: ['zod'],
  },
  build: {
    rollupOptions: {
      output: {
        chunkFileNames: chunkFileName,
        assetFileNames: (asset) =>
          asset.names.some((name) => name.startsWith('OpenUiProgram'))
            ? 'assets/openui/[name]-[hash][extname]'
            : 'assets/[name]-[hash][extname]',
      },
    },
  },
  define: {
    __BUILD_ID__: JSON.stringify(buildId()),
  },
  plugins: [
    react(),
    tailwindcss(),
    VitePWA({
      strategies: 'injectManifest',
      srcDir: 'sw',
      filename: 'sw.ts',
      registerType: 'prompt',
      injectRegister: false,
      manifest: {
        name: 'corgi',
        short_name: 'corgi',
        description: 'Personal AI chat',
        theme_color: '#0084ff',
        background_color: '#ffffff',
        display: 'standalone',
        start_url: '/',
        icons: [
          { src: '/icon-192.png', sizes: '192x192', type: 'image/png' },
          { src: '/icon-512.png', sizes: '512x512', type: 'image/png' },
        ],
      },
      injectManifest: {
        globPatterns: ['**/*.{js,css,html,ico,png,svg}'],
        globIgnores: ['assets/openui/**', 'assets/a2ui/**'],
        rollupFormat: 'iife',
      },
    }),
  ],
  test: {
    environment: 'jsdom',
    globals: true,
    setupFiles: './src/test-setup.ts',
  },
})
