import { readFileSync } from 'node:fs'
import { describe, expect, it } from 'vitest'
import { A2UI_CATALOG_PATH, serializeA2uiCatalog } from './a2uiCatalogGenerator'

describe('serializeA2uiCatalog', () => {
  it('checked-in frontend catalog equals generator output byte for byte', async () => {
    expect(readFileSync(A2UI_CATALOG_PATH, 'utf8')).toBe(await serializeA2uiCatalog())
  })
})
