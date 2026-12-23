import { writeFileSync } from 'node:fs'
import { join } from 'node:path'
import { generateA2uiAgentCatalog, serializeA2uiAgentCatalog } from './a2uiAgentCatalogGenerator'

const target = join(__dirname, '..', 'ui', 'formats', 'a2ui-agent-catalog.json')
writeFileSync(target, serializeA2uiAgentCatalog(generateA2uiAgentCatalog()))
console.log(`wrote ${target}`)
