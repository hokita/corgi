import { readFileSync } from 'node:fs'
import { resolve } from 'node:path'
import { A2UI_CHECK_FUNCTIONS } from '../ui/formats/a2ui/withoutChecks'
import { describe, expect, it } from 'vitest'
import {
  A2UI_BASIC_COMPONENTS,
  A2UI_COMMON_TYPES,
  CORGI_A2UI_AGENT_CATALOG_ID,
  CORGI_A2UI_COMPONENTS,
} from '../ui/formats/a2uiAgentCatalog'
import { generateA2uiAgentCatalog, serializeA2uiAgentCatalog } from './a2uiAgentCatalogGenerator'

const CHECKED_IN_PATH = resolve(__dirname, '../ui/shared/a2ui-agent-catalog.json')

function refs(value: unknown): string[] {
  if (Array.isArray(value)) return value.flatMap(refs)
  if (typeof value !== 'object' || value === null) return []
  return Object.entries(value).flatMap(([key, child]) =>
    key === '$ref' && typeof child === 'string' ? [child] : refs(child)
  )
}

describe('generateA2uiAgentCatalog', () => {
  const catalog = generateA2uiAgentCatalog()

  it('checked-in catalog equals generator output byte for byte', async () => {
    expect(readFileSync(CHECKED_IN_PATH, 'utf8')).toBe(await serializeA2uiAgentCatalog(catalog))
  })

  it('is one corgi catalog with the 14 basic components and the 5 corgi components', () => {
    expect(catalog.catalogId).toBe(CORGI_A2UI_AGENT_CATALOG_ID)
    expect(catalog.protocolVersion).toBe('1.0')
    expect(Object.keys(catalog.components as object).sort()).toEqual(
      [...A2UI_BASIC_COMPONENTS, ...CORGI_A2UI_COMPONENTS].sort()
    )
    expect(A2UI_BASIC_COMPONENTS).toHaveLength(14)
    expect(CORGI_A2UI_COMPONENTS).toEqual(['Table', 'Chart', 'Diagram', 'Sequence', 'Flashcards'])
  })

  it('leaves out images, media and modals', () => {
    for (const name of ['Image', 'Video', 'AudioPlayer', 'Modal']) {
      expect(Object.keys(catalog.components as object)).not.toContain(name)
    }
  })

  it('has no form checks: no Checkable mixin, no checks property and no check functions', async () => {
    const text = await serializeA2uiAgentCatalog(catalog)
    expect(text).not.toMatch(/Checkable|"@?checks"|CheckRule/)
    const functions = Object.keys(catalog.functions as object)
    for (const name of A2UI_CHECK_FUNCTIONS) expect(functions).not.toContain(name)
    expect(functions.sort()).toEqual(
      [
        'formatString',
        'formatNumber',
        'formatCurrency',
        'formatDate',
        'pluralize',
        'openUrl',
        'and',
        'or',
        'not',
      ].sort()
    )
  })

  it('names no catalog-wide unions, so the SDK derives them from the components', () => {
    expect(Object.keys(catalog.$defs as object)).not.toContain('anyComponent')
    expect(Object.keys(catalog.$defs as object)).not.toContain('anyFunction')
  })

  it('refers only to its own $defs or to A2UI common types by absolute URL', () => {
    const defs = Object.keys(catalog.$defs as object)
    for (const ref of refs(catalog)) {
      const local = /^#\/\$defs\/(\w+)$/.exec(ref)?.[1]
      const common =
        /^https:\/\/a2ui\.org\/specification\/v1_0\/common_types\.json#\/\$defs\/(\w+)$/.exec(
          ref
        )?.[1]
      if (local) expect(defs).toContain(local)
      else expect(A2UI_COMMON_TYPES).toContain(common)
    }
  })
})
