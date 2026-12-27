import { describe, expect, it } from 'vitest'
import catalogDocument from '../shared/a2ui-agent-catalog.json'
import { a2uiAgentFormat } from './a2uiAgent'

type Json = Record<string, unknown>

const BASES: Record<string, Record<string, string>> = {
  Button: { child: 'Text("Go")', action: 'Event("go")' },
  Card: { child: 'Text("x")' },
  Chart: {
    kind: '"bar"',
    title: '"Rent"',
    x: '{label: "City", type: "category", values: ["Tokyo", "Osaka"]}',
    series: '[{label: "Rent", values: [1, 2]}]',
  },
  CheckBox: { label: '"Agree"', value: '$/form/agree' },
  ChoicePicker: { options: '[{label: "Low", value: "low"}]', value: '$/form/budget' },
  Column: { children: '[Text("x")]' },
  DateTimeInput: { value: '$/form/date' },
  Diagram: {
    kind: '"flowchart"',
    title: '"Flow"',
    nodes: '[{id: "a", label: "A"}, {id: "b", label: "B"}]',
    edges: '[{from: "a", to: "b"}]',
  },
  Divider: {},
  Flashcards: { title: '"Deck"', cards: '[{front: "a", back: "b"}]' },
  Icon: { name: '"star"' },
  List: { children: '[Text("x")]' },
  Row: { children: '[Text("x")]' },
  Sequence: {
    title: '"Login"',
    participants: '[{id: "app", label: "App"}, {id: "api", label: "API"}]',
    messages: '[{from: "app", to: "api", label: "POST /login"}]',
  },
  Slider: { max: '10', value: '$/form/n' },
  Table: { columns: '[{label: "City"}]', rows: '[{cells: ["Tokyo"]}]' },
  Tabs: { tabs: '[{title: "A", child: Text("x")}]' },
  Text: { text: '"x"' },
  TextField: { label: '"Name"', value: '$/form/name' },
}

interface Param {
  name: string
  optional: boolean
}

function signatures(): Map<string, Param[]> {
  const out = new Map<string, Param[]>()
  for (const match of a2uiAgentFormat.prompt([]).matchAll(/^• ([A-Z]\w*)\(([^\n]*)\)\s*$/gm)) {
    out.set(
      match[1],
      match[2].split(', ').map((arg) => {
        const name = arg.split(/[? ]/)[0]
        return { name, optional: arg.startsWith(`${name}?`) }
      })
    )
  }
  return out
}

function requiredOf(schema: Json, out = new Set<string>()): Set<string> {
  for (const name of (schema.required as string[] | undefined) ?? []) out.add(name)
  for (const sub of (schema.allOf as Json[] | undefined) ?? []) requiredOf(sub, out)
  return out
}

const components = (catalogDocument as unknown as { components: Record<string, Json> }).components
const SIGNATURES = signatures()

function call(name: string, params: Param[], override: Record<string, string>): string {
  const values = params.map((p) => override[p.name] ?? BASES[name][p.name] ?? '_')
  while (values.length > 0 && values[values.length - 1] === '_') values.pop()
  return `surface("answer")\nroot = Column([c])\nc = ${name}(${values.join(', ')})`
}

const OPTIONAL = [...SIGNATURES].flatMap(([name, params]) =>
  params.filter((p) => p.optional).map((p) => ({ name, param: p.name, params }))
)

describe('A2UI optional positional arguments: the signature and decode agree', () => {
  it('has a base call for every component signature', () => {
    expect([...SIGNATURES.keys()].sort()).toEqual(Object.keys(BASES).sort())
  })

  it.each([...SIGNATURES])(
    '%s: its ? markers are exactly the optional catalog properties',
    (name, params) => {
      const required = requiredOf(components[name])
      for (const p of params) expect([p.name, p.optional]).toEqual([p.name, !required.has(p.name)])
    }
  )

  it.each([...SIGNATURES.keys()])('%s: the base call decodes', (name) => {
    const decoded = a2uiAgentFormat.decode(call(name, SIGNATURES.get(name) ?? [], {}))
    expect(decoded.ok ? 'ok' : decoded.errors).toBe('ok')
  })

  it.each(OPTIONAL)(
    '$name($param?) accepts _ and null in its position',
    ({ name, param, params }) => {
      for (const value of ['_', 'null']) {
        const source = call(name, params, { [param]: value })
        const decoded = a2uiAgentFormat.decode(source)
        expect(decoded.ok ? 'ok' : `${value}: ${decoded.errors.join('; ')}`).toBe('ok')
      }
    }
  )
})
