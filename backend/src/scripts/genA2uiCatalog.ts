import { mkdirSync, writeFileSync } from 'node:fs'
import { dirname, join } from 'node:path'
import { a2uiCatalog } from '../ui/formats/a2ui'

const target = join(__dirname, '..', '..', '..', 'frontend', 'public', 'a2ui', 'catalog', 'v1.json')
mkdirSync(dirname(target), { recursive: true })
writeFileSync(
  target,
  JSON.stringify(a2uiCatalog(['table', 'chart', 'diagram', 'sequence', 'flashcards']), null, 2) +
    '\n'
)
console.log(`wrote ${target}`)
