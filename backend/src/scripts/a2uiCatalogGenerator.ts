import { join } from 'node:path'
import { a2uiCatalog } from '../ui/formats/a2ui'
import { formatJson } from './formatJson'

export const A2UI_CATALOG_PATH = join(
  __dirname,
  '..',
  '..',
  '..',
  'frontend',
  'public',
  'a2ui',
  'catalog',
  'v1.json'
)

export function serializeA2uiCatalog(): Promise<string> {
  return formatJson(
    a2uiCatalog(['table', 'chart', 'diagram', 'sequence', 'flashcards']),
    A2UI_CATALOG_PATH
  )
}
