import { test } from 'node:test'
import assert from 'node:assert/strict'
import { orphanImages, trackedDocImages, trackedDocuments } from './docs-images.mjs'

test('an image is an orphan when no document names its file', () => {
  const documents = ['![rent](images/rent-table.png)', '<img src="../shots/tobe-a.webp">']
  assert.deepEqual(
    orphanImages(
      ['docs/images/rent-table.png', 'docs/shots/tobe-a.webp', 'docs/shots/old.png'],
      documents
    ),
    ['docs/shots/old.png']
  )
})

test('every image under docs/ is referenced by a Markdown or HTML file', () => {
  assert.deepEqual(orphanImages(trackedDocImages(), trackedDocuments()), [])
})
