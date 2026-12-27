import { describe, it, expect } from 'vitest'
import { z } from 'zod'
import type { JsonSchema } from '../core/model'
import { portableSchema } from './portableSchema'
import { tableProps } from './shared/catalog'

function walk(schema: JsonSchema, visit: (node: JsonSchema) => void): void {
  visit(schema)
  for (const child of Object.values(schema.properties ?? {})) walk(child, visit)
  if (schema.items) walk(schema.items, visit)
  for (const option of schema.anyOf ?? []) walk(option, visit)
}

describe('portableSchema', () => {
  it('turns the table props into the portable subset: fixed keys, all required, optionals nullable', () => {
    const schema = portableSchema(z.toJSONSchema(tableProps))
    walk(schema, (node) => {
      if (node.type !== 'object') return
      expect(node.additionalProperties).toBe(false)
      expect(node.required).toEqual(Object.keys(node.properties ?? {}))
    })
    const title = schema.properties?.title
    expect(title?.anyOf?.map((option) => option.type)).toEqual(['string', 'null'])
    expect(schema).not.toHaveProperty('$schema')
  })

  it('rejects keywords outside the portable subset', () => {
    expect(() =>
      portableSchema({ type: 'object', patternProperties: { '^x': { type: 'string' } } })
    ).toThrow('patternProperties')
    expect(() =>
      portableSchema({ type: 'object', additionalProperties: { type: 'string' } })
    ).toThrow('additionalProperties')
    expect(() => portableSchema({ $ref: '#/$defs/x' })).toThrow('$ref')
    expect(() => portableSchema({ type: 'string', format: 'email' })).toThrow('format')
  })

  it('rejects free-form maps', () => {
    expect(() => portableSchema(z.toJSONSchema(z.record(z.string(), z.number())))).toThrow(
      'outside the portable subset'
    )
  })
})
