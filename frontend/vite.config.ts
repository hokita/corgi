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

const OPENUI_ONLY_MODULES = [
  '/node_modules/@openuidev/',
  '/node_modules/lucide-react/',
  WITHOUT_MATH,
]

function openUiChunk(chunk: { name: string; moduleIds: readonly string[] }): boolean {
  return (
    chunk.name === 'OpenUiProgram' ||
    chunk.moduleIds.every((id) => OPENUI_ONLY_MODULES.some((path) => id.includes(path)))
  )
}

export default defineConfig({
  resolve: {
    alias: {
      'rehype-katex': WITHOUT_MATH,
    },
  },
  build: {
    rollupOptions: {
      output: {
        chunkFileNames: (chunk) =>
          openUiChunk(chunk) ? 'assets/openui/[name]-[hash].js' : 'assets/[name]-[hash].js',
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
        globIgnores: ['assets/openui/**'],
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
