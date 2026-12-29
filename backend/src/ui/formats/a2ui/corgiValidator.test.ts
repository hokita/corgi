import { describe, expect, it } from 'vitest'
import catalog from '../../shared/a2ui-agent-catalog.json'
import { A2UI_ANNOTATION_KEYWORDS, A2UI_SCHEMA_KEYWORDS } from './corgiValidator'

describe('the schema keywords the validator reads', () => {
  function keywords(value: unknown, out: Set<string>): Set<string> {
    if (Array.isArray(value)) value.forEach((item) => keywords(item, out))
    if (typeof value !== 'object' || value === null || Array.isArray(value)) return out
    for (const [key, child] of Object.entries(value)) {
      out.add(key)
      if (key === 'properties') Object.values(child as object).forEach((p) => keywords(p, out))
      else if (
        !['enum', 'const', 'required', 'default', 'description', 'title', 'examples'].includes(key)
      ) {
        keywords(child, out)
      }
    }
    return out
  }

  it('cover every keyword in the basic components, Weight and the functions', () => {
    const corgi = new Set(['Table', 'Chart', 'Diagram', 'Sequence', 'Flashcards'])
    const used = new Set<string>()
    for (const [name, schema] of Object.entries(catalog.components)) {
      if (!corgi.has(name)) keywords(schema, used)
    }
    keywords(catalog.functions, used)
    keywords(catalog.$defs, used)
    const known = new Set<string>([...A2UI_SCHEMA_KEYWORDS, ...A2UI_ANNOTATION_KEYWORDS])
    const definitions = new Set(['Weight', ...Object.keys(catalog.functions)])
    expect([...used].filter((key) => !known.has(key) && !definitions.has(key))).toEqual([])
  })
})
