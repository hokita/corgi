import { writeFileSync } from 'node:fs'
import {
  OPENUI_LIBRARY_PROMPT_PATH,
  OPENUI_LIBRARY_SCHEMA_PATH,
  generateOpenUILibrary,
  serializeOpenUILibrary,
} from './openuiLibraryGenerator'

async function main(): Promise<void> {
  const files = await serializeOpenUILibrary(await generateOpenUILibrary())
  writeFileSync(OPENUI_LIBRARY_SCHEMA_PATH, files.schema)
  writeFileSync(OPENUI_LIBRARY_PROMPT_PATH, files.prompt)
  console.log(`wrote ${OPENUI_LIBRARY_SCHEMA_PATH} and ${OPENUI_LIBRARY_PROMPT_PATH}`)
}

void main()
