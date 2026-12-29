import { resolve } from 'node:path'
import { check, resolveConfig } from 'prettier'
import { describe, expect, it } from 'vitest'
import { formatJson } from './formatJson'

const target = resolve(__dirname, '../ui/shared/example.json')

describe('formatJson', () => {
  it('formats JSON the way the repo prettier config does', async () => {
    expect(await formatJson({ items: [1, 2], name: 'corgi' }, target)).toBe(
      '{ "items": [1, 2], "name": "corgi" }\n'
    )
  })

  it('produces text the repo prettier check accepts', async () => {
    const value = { components: { Table: { properties: { rows: { type: 'array' } } } } }
    const text = await formatJson(value, target)
    expect(await check(text, { ...(await resolveConfig(target)), filepath: target })).toBe(true)
  })
})
