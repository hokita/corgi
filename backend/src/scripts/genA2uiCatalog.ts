import { mkdirSync, writeFileSync } from 'node:fs'
import { dirname } from 'node:path'
import { A2UI_CATALOG_PATH, serializeA2uiCatalog } from './a2uiCatalogGenerator'

async function main(): Promise<void> {
  mkdirSync(dirname(A2UI_CATALOG_PATH), { recursive: true })
  writeFileSync(A2UI_CATALOG_PATH, await serializeA2uiCatalog())
  console.log(`wrote ${A2UI_CATALOG_PATH}`)
}

void main()
