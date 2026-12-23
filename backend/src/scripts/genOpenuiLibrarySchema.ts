import { writeFileSync } from 'node:fs'
import { join } from 'node:path'
import { generateOpenUILibrary, serializeOpenUILibrary } from './openuiLibraryGenerator'

async function main(): Promise<void> {
  const files = serializeOpenUILibrary(await generateOpenUILibrary())
  const dir = join(__dirname, '..', 'ui', 'formats')
  writeFileSync(join(dir, 'openui-library.schema.json'), files.schema)
  writeFileSync(join(dir, 'openui-library.prompt.json'), files.prompt)
  console.log(`wrote ${dir}/openui-library.{schema,prompt}.json`)
}

void main()
