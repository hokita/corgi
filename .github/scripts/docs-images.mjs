import { execFileSync } from 'node:child_process'
import { readFileSync } from 'node:fs'
import { basename } from 'node:path'
import { fileURLToPath } from 'node:url'

const root = fileURLToPath(new URL('../../', import.meta.url))

function trackedFiles(...patterns) {
  return execFileSync('git', ['ls-files', '-z', '--', ...patterns], { cwd: root, encoding: 'utf8' })
    .split('\0')
    .filter(Boolean)
}

export function trackedDocImages() {
  return trackedFiles(...['png', 'jpg', 'jpeg', 'gif', 'webp', 'svg'].map((ext) => `docs/*.${ext}`))
}

export function trackedDocuments() {
  return trackedFiles('*.md', '*.html').map((path) => readFileSync(root + path, 'utf8'))
}

export function orphanImages(images, documents) {
  return images.filter((image) => !documents.some((text) => text.includes(basename(image))))
}
