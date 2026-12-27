import { createHash } from 'node:crypto'
import { readdirSync, readFileSync } from 'node:fs'
import { join, relative, resolve, sep } from 'node:path'
import { describe, expect, it } from 'vitest'

const repo = resolve(__dirname, '../../../..')
const searched = ['backend/src', 'frontend/src', 'frontend/sw']

function filesUnder(dir: string): string[] {
  return readdirSync(dir, { recursive: true, withFileTypes: true })
    .filter((entry) => entry.isFile())
    .map((entry) => join(entry.parentPath, entry.name))
}

function digest(file: string): string {
  return createHash('sha256').update(readFileSync(file)).digest('hex')
}

describe('backend/src/ui/shared', () => {
  it('is the only copy of each shared file in the repo', () => {
    const shared = new Set(filesUnder(__dirname).map(digest))
    const copies = searched
      .flatMap((dir) => filesUnder(join(repo, dir)))
      .filter((file) => !file.startsWith(__dirname + sep) && shared.has(digest(file)))
      .map((file) => relative(repo, file))
    expect(copies).toEqual([])
  })
})
