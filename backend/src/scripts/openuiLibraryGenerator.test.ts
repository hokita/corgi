import { readFileSync } from 'node:fs'
import { resolve } from 'node:path'
import { describe, expect, it } from 'vitest'
import { generateOpenUILibrary, serializeOpenUILibrary } from './openuiLibraryGenerator'
import {
  OPENUI_LEGACY_COMPONENTS,
  OPENUI_LIBRARY_COMPONENTS,
} from '../ui/formats/openuiLibraryDefinition'

const ui = resolve(__dirname, '../ui')

const EXCLUDED = [
  'Image',
  'ImageBlock',
  'ImageGallery',
  'Modal',
  'Carousel',
  'EditableTable',
  'CodeBlock',
  'Query(',
  'Mutation(',
]

describe('generateOpenUILibrary', () => {
  it('checked-in schema equals generator output', async () => {
    const files = await serializeOpenUILibrary(await generateOpenUILibrary())
    expect(readFileSync(resolve(ui, 'shared/openui-library.schema.json'), 'utf8')).toBe(
      files.schema
    )
    expect(readFileSync(resolve(ui, 'formats/openui-library.prompt.json'), 'utf8')).toBe(
      files.prompt
    )
  })

  it('defines the 37 curated components plus Diagram, Sequence and Flashcards', async () => {
    const { components } = await generateOpenUILibrary()
    expect(OPENUI_LIBRARY_COMPONENTS).toHaveLength(40)
    expect([...components].sort()).toEqual([...OPENUI_LIBRARY_COMPONENTS].sort())
  })

  it('never offers FollowUpBlock or FollowUpItem: corgi shows its own suggestion chips', async () => {
    const { prompt, components } = await generateOpenUILibrary()
    expect(OPENUI_LEGACY_COMPONENTS).toEqual(['FollowUpBlock', 'FollowUpItem'])
    expect(prompt).not.toContain('FollowUp')
    for (const name of OPENUI_LEGACY_COMPONENTS) expect(components).not.toContain(name)
  })

  it('still parses FollowUpBlock and FollowUpItem, so older answers and a stray block render', async () => {
    const { schema } = await generateOpenUILibrary()
    const defs = Object.keys(schema.$defs ?? {})
    for (const name of OPENUI_LEGACY_COMPONENTS) expect(defs).toContain(name)
  })

  it('never offers an excluded component, an image or a binding', async () => {
    const { prompt, schema } = await generateOpenUILibrary()
    for (const name of EXCLUDED) expect(prompt).not.toContain(name)
    expect(prompt).not.toContain('image?')
    expect(prompt).not.toContain('$variables')
    expect(JSON.stringify(schema)).not.toContain('"src"')
  })

  it('lets Card, TabItem and AccordionItem hold Diagram, Sequence and Flashcards', async () => {
    const { prompt } = await generateOpenUILibrary()
    for (const parent of ['Card(children:', 'TabItem(value:', 'AccordionItem(value:']) {
      const line = prompt.split('\n').find((l) => l.startsWith(parent))
      expect(line).toMatch(/Diagram \| Sequence \| Flashcards/)
    }
  })

  it('describes corgi components with their render guidance', async () => {
    const { prompt } = await generateOpenUILibrary()
    const diagram = prompt.split('\n').find((l) => l.startsWith('Diagram('))
    expect(diagram).toContain('Show a process as a flowchart')
  })

  it('never asks for only the changed statements: every corgi block is a whole program', async () => {
    const { prompt } = await generateOpenUILibrary()
    expect(prompt).not.toContain('ONLY the changed')
    expect(prompt).not.toContain('dashboard')
  })

  it('states the length and size limits of corgi components, which the parser does not check', async () => {
    const { prompt } = await generateOpenUILibrary()
    const line = (name: string) => prompt.split('\n').find((l) => l.startsWith(`${name}(`))!
    expect(line('Sequence')).toContain('participants[].label ≤30 chars')
    expect(line('Sequence')).toContain('messages[].label ≤60 chars')
    expect(line('Sequence')).toMatch(/participants 2–\d+ items/)
    expect(line('Diagram')).toMatch(/nodes[^;]*items/)
    expect(line('Flashcards')).toContain('cards[].front ≤')
  })

  it('makes option descriptions optional and the last argument, so a short option needs only a label and a value', async () => {
    const { prompt } = await generateOpenUILibrary()
    const line = (name: string) => prompt.split('\n').find((l) => l.startsWith(`${name}(`))
    const note = ' — description only when the label alone is unclear, ≤40 chars'
    expect(line('RadioItem')).toBe(
      `RadioItem(label: string, value: string, description?: string)${note}`
    )
    expect(line('CheckBoxItem')).toBe(
      `CheckBoxItem(label: string, name: string, defaultChecked?: boolean, description?: string)${note}`
    )
  })

  it('asks for commands and code in Steps details as backticked code, and titles without numbers', async () => {
    const { prompt } = await generateOpenUILibrary()
    const steps = prompt.split('\n').find((l) => l.startsWith('StepsItem('))
    expect(steps).toContain('`backticks`')
    expect(steps).toContain('no number')
  })

  it('opens with corgi inline guidance instead of an all-code response', async () => {
    const { prompt } = await generateOpenUILibrary()
    expect(prompt).not.toContain('ENTIRE response')
    expect(prompt.split('\n')[0]).toContain('openui-lang')
  })
})
