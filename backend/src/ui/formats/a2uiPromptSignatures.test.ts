import { describe, expect, it } from 'vitest'
import { a2uiAgentFormat } from './a2uiAgent'
import catalogDocument from '../shared/a2ui-agent-catalog.json'
import type { JsonSchema } from '../shared/jsonSchema'

const components = (catalogDocument as unknown as { components: Record<string, JsonSchema> })
  .components

const ENVELOPE = new Set(['id', 'component', '@accessibility', '@metadata', '@catalogId'])

interface Signature {
  args: string[]
  keys: Record<string, string[]>
}

function signatures(prompt: string): Record<string, Signature> {
  const section = prompt.split('## Positional Component Signatures')[1].split('\n## ')[0]
  const out: Record<string, Signature> = {}
  let current: Signature | undefined
  let prop = ''
  for (const line of section.split('\n')) {
    const head = /^• (\w+)\((.*)\)$/.exec(line)
    if (head) {
      current = { args: head[2].split(', ').map((arg) => arg.split(/[? ]/)[0]), keys: {} }
      out[head[1]] = current
      continue
    }
    const property = /^ {2}- (\w+):/.exec(line)
    if (property) prop = property[1]
    const key = /^ {4}\* (\w+)/.exec(line)
    if (key && current) (current.keys[prop] ??= []).push(key[1])
  }
  return out
}

function nestedKeys(schema: JsonSchema | undefined): string[] {
  if (!schema) return []
  const object = (schema.items as JsonSchema | undefined) ?? schema
  return Object.keys((object.properties as Record<string, JsonSchema> | undefined) ?? {})
}

const prompted = signatures(a2uiAgentFormat.prompt([]))

describe('the generated A2UI prompt signatures', () => {
  it('lists a signature for every catalog component', () => {
    expect(Object.keys(prompted).sort()).toEqual(Object.keys(components).sort())
  })

  it("gives Chart's series exactly the catalog's series keys", () => {
    expect(prompted.Chart.keys.series).toEqual(['label', 'values'])
  })

  it.each(Object.keys(components))(
    '%s lists only its own arguments and nested keys, from its own schema',
    (name) => {
      const schema = components[name]
      const properties = (schema.properties as Record<string, JsonSchema>) ?? {}
      const own = Object.keys(properties).filter((key) => !ENVELOPE.has(key))
      expect([...prompted[name].args].sort()).toEqual([...own].sort())
      for (const [prop, keys] of Object.entries(prompted[name].keys)) {
        expect(keys).toEqual(nestedKeys(properties[prop]))
      }
    }
  )
})
