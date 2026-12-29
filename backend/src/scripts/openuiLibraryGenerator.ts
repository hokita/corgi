import { join } from 'node:path'
import type { Library, LibraryJSONSchema } from '@openuidev/lang-core'
import {
  OPENUI_LIBRARY_PROMPT_OPTIONS,
  curateOpenUILibrary,
} from '../ui/formats/openuiLibraryDefinition'
import type { OpenUILibraryUse } from '../ui/formats/openuiLibraryDefinition'
import { formatJson } from './formatJson'

export interface GeneratedOpenUILibrary {
  components: string[]
  schema: LibraryJSONSchema
  prompt: string
}

export interface OpenUILibraryFiles {
  schema: string
  prompt: string
}

export async function generateOpenUILibrary(): Promise<GeneratedOpenUILibrary> {
  const [{ openuiChatLibrary }, { createLibrary, defineComponent }, { z }] = await Promise.all([
    import('@openuidev/react-ui'),
    import('@openuidev/lang-core'),
    import('zod'),
  ])
  const curate = (use: OpenUILibraryUse) =>
    curateOpenUILibrary(
      openuiChatLibrary as Required<Library<unknown>>,
      { Diagram: null, Sequence: null, Flashcards: null },
      {
        createLibrary,
        defineComponent,
        fromJSONSchema: (schema) => z.fromJSONSchema(schema as never),
      },
      use
    )
  const offered = curate('prompt')
  return {
    components: Object.keys(offered.components),
    schema: curate('parse').toJSONSchema(),
    prompt: offered.prompt(OPENUI_LIBRARY_PROMPT_OPTIONS),
  }
}

export const OPENUI_LIBRARY_SCHEMA_PATH = join(
  __dirname,
  '..',
  'ui',
  'shared',
  'openui-library.schema.json'
)
export const OPENUI_LIBRARY_PROMPT_PATH = join(
  __dirname,
  '..',
  'ui',
  'formats',
  'openui-library.prompt.json'
)

export async function serializeOpenUILibrary(
  library: GeneratedOpenUILibrary
): Promise<OpenUILibraryFiles> {
  return {
    schema: await formatJson(library.schema, OPENUI_LIBRARY_SCHEMA_PATH),
    prompt: await formatJson(library.prompt, OPENUI_LIBRARY_PROMPT_PATH),
  }
}
