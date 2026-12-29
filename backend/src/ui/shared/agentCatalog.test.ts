import { describe, expect, it } from 'vitest'
import catalogDocument from './a2ui-agent-catalog.json'
import { agentCatalog, parseAgentCatalog } from './agentCatalog'

describe('agent catalog', () => {
  it('reads the shipped catalog components, functions and definitions', () => {
    expect(Object.keys(agentCatalog.components)).toEqual(Object.keys(catalogDocument.components))
    expect(Object.keys(agentCatalog.functions)).toEqual(Object.keys(catalogDocument.functions))
    expect(Object.keys(agentCatalog.$defs)).toEqual(Object.keys(catalogDocument.$defs))
  })

  it('rejects a catalog without components', () => {
    expect(() => parseAgentCatalog({ functions: {}, $defs: {} })).toThrow('invalid catalog')
  })

  it('rejects a component schema that is not an object', () => {
    expect(() =>
      parseAgentCatalog({ components: { Table: 'table' }, functions: {}, $defs: {} })
    ).toThrow('invalid catalog')
  })
})
