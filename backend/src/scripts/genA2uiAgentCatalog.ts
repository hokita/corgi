import { writeFileSync } from 'node:fs'
import {
  A2UI_AGENT_CATALOG_PATH,
  generateA2uiAgentCatalog,
  serializeA2uiAgentCatalog,
} from './a2uiAgentCatalogGenerator'

async function main(): Promise<void> {
  writeFileSync(
    A2UI_AGENT_CATALOG_PATH,
    await serializeA2uiAgentCatalog(generateA2uiAgentCatalog())
  )
  console.log(`wrote ${A2UI_AGENT_CATALOG_PATH}`)
}

void main()
