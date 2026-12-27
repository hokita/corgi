import { writeFileSync } from 'node:fs'
import { join } from 'node:path'
import { generateOpenUILibrary, serializeOpenUILibrary } from './openuiLibraryGenerator'

async function main(): Promise<void> {
  const files = serializeOpenUILibrary(await generateOpenUILibrary())
  const schema = join(__dirname, '..', 'ui', 'shared', 'openui-library.schema.json')
  const prompt = join(__dirname, '..', 'ui', 'formats', 'openui-library.prompt.json')
  writeFileSync(schema, files.schema)
  writeFileSync(prompt, files.prompt)
  console.log(`wrote ${schema} and ${prompt}`)
}

void main()
