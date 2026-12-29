import { z } from 'zod'
import catalogDocument from './a2ui-agent-catalog.json'
import type { JsonSchema } from './jsonSchema'

const schemaMap = z.record(z.string(), z.record(z.string(), z.unknown()))

const agentCatalogSchema = z.object({
  components: schemaMap,
  functions: schemaMap,
  $defs: schemaMap,
})

interface AgentCatalog {
  components: Record<string, JsonSchema>
  functions: Record<string, JsonSchema>
  $defs: Record<string, JsonSchema>
}

export function parseAgentCatalog(value: unknown): AgentCatalog {
  const parsed = agentCatalogSchema.safeParse(value)
  if (!parsed.success) throw new Error(`invalid catalog: ${parsed.error.message}`)
  return parsed.data
}

export const agentCatalog = parseAgentCatalog(catalogDocument)
