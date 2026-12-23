import type { Library, LibraryJSONSchema } from '@openuidev/lang-core'
import {
  OPENUI_LIBRARY_PROMPT_OPTIONS,
  curateOpenUILibrary,
} from '../ui/formats/openuiLibraryDefinition'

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
  const library = curateOpenUILibrary(
    openuiChatLibrary as Required<Library<unknown>>,
    { Diagram: null, Sequence: null, Flashcards: null },
    {
      createLibrary,
      defineComponent,
      fromJSONSchema: (schema) => z.fromJSONSchema(schema as never),
    }
  )
  return {
    components: Object.keys(library.components),
    schema: library.toJSONSchema(),
    prompt: library.prompt(OPENUI_LIBRARY_PROMPT_OPTIONS),
  }
}

export function serializeOpenUILibrary(library: GeneratedOpenUILibrary): OpenUILibraryFiles {
  return {
    schema: JSON.stringify(library.schema, null, 2) + '\n',
    prompt: JSON.stringify(library.prompt) + '\n',
  }
}
