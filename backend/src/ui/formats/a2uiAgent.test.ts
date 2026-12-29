import { readFileSync } from 'node:fs'
import { join } from 'node:path'
import { describe, expect, it } from 'vitest'
import { z } from 'zod'
import type { UiItem } from '../../providers/AIProvider'
import { answerContent } from '../../eval/contentKinds'
import {
  A2UI_AGENT_EXAMPLES,
  A2UI_AGENT_OVERLAY_RULES,
  a2uiAgentFormat,
  a2uiAgentSdkPrompt,
  rawExpressSnippet,
} from './a2uiAgent'
import catalogDocument from '../shared/a2ui-agent-catalog.json'
import { CORGI_A2UI_COMPONENTS } from './a2uiAgentCatalog'
import { a2uiSummary } from './a2uiSummary'
import { a2uiComponentNames } from './a2ui/surfaceMessages'

const fixture = (name: string) =>
  readFileSync(join(__dirname, 'fixtures', 'a2ui-agent', `${name}.txt`), 'utf8')

function componentsOf(source: string): string[] {
  const decoded = a2uiAgentFormat.decode(source)
  if (!decoded.ok) throw new Error(decoded.errors.join('; '))
  const item = decoded.items[0] as { args: { messages: unknown[] } }
  return a2uiComponentNames(item.args.messages)
}

function decodeFailure(source: string) {
  const decoded = a2uiAgentFormat.decode(source)
  if (decoded.ok) throw new Error('expected a failure')
  return decoded
}

function nestedEnums(schema: unknown, depth = 0): string[][] {
  if (Array.isArray(schema)) return schema.flatMap((item) => nestedEnums(item, depth))
  if (typeof schema !== 'object' || schema === null) return []
  const node = schema as Record<string, unknown>
  const own = depth > 1 && Array.isArray(node.enum) ? [node.enum.map(String)] : []
  const below = Object.entries(node).flatMap(([key, value]) =>
    key === 'enum' ? [] : nestedEnums(value, key === 'properties' ? depth + 1 : depth)
  )
  return [...own, ...below]
}

describe('a2uiAgentFormat nested choices', () => {
  it('names the allowed values of every nested choice in a corgi component', () => {
    const corgi = catalogDocument.components as Record<string, unknown>
    const enums = CORGI_A2UI_COMPONENTS.flatMap((name) => nestedEnums(corgi[name]))
    expect(enums).toContainEqual(['left', 'right'])
    const text = a2uiAgentFormat.prompt([])
    for (const values of enums) {
      expect(text).toContain(`Must be one of: ${values.map((v) => `'${v}'`).join(', ')}`)
    }
  })
})

describe('a2uiAgentFormat', () => {
  it('reads <a2ui> tag blocks', () => {
    expect(a2uiAgentFormat.mode).toBe('a2ui')
    expect(a2uiAgentFormat.fence).toEqual({ open: '<a2ui>', close: '</a2ui>' })
  })

  it('prompt contains the SDK snippet and 4 overlay rules', () => {
    const prompt = a2uiAgentFormat.prompt([])
    expect(prompt.startsWith(a2uiAgentSdkPrompt())).toBe(true)
    expect(A2UI_AGENT_OVERLAY_RULES).toHaveLength(4)
    for (const rule of A2UI_AGENT_OVERLAY_RULES) expect(prompt).toContain(rule)
    expect(prompt).toContain('# A2UI Express DSL Output Contract')
    expect(prompt).toContain('• ChoicePicker(')
    expect(prompt).toContain('• Table(')
  })

  it('prompt teaches no form checks', () => {
    const prompt = a2uiAgentFormat.prompt([])
    expect(rawExpressSnippet()).toContain('7. Logic and validation')
    expect(prompt).not.toContain('Logic and validation')
    expect(prompt).not.toMatch(/\?required|\?regex|check rules?|checks\?|@checks|email\(/)
  })

  it('prompt names none of the left-out components', () => {
    const prompt = a2uiAgentFormat.prompt([])
    for (const name of ['Image', 'Video', 'AudioPlayer', 'Modal']) {
      expect(prompt).not.toContain(`• ${name}(`)
    }
  })

  it('has 4 examples, each a valid surface', () => {
    expect(A2UI_AGENT_EXAMPLES).toHaveLength(4)
    const prompt = a2uiAgentFormat.prompt([])
    for (const example of A2UI_AGENT_EXAMPLES) {
      expect(prompt).toContain(`<a2ui>\n${example}\n</a2ui>`)
      expect(a2uiAgentFormat.decode(example)).toMatchObject({ ok: true })
    }
  })

  it('the form example binds inputs to /form and submits them with a Button event', () => {
    expect(A2UI_AGENT_EXAMPLES[0]).toMatch(/\$\/form\//)
    expect(A2UI_AGENT_EXAMPLES[0]).toMatch(/Button\(.*Event\(/)
  })

  it('the list example links with https', () => {
    expect(A2UI_AGENT_EXAMPLES[1]).toMatch(/https:\/\//)
  })

  it('the comparison example pairs a Table with a Chart that shows what the table does not', () => {
    expect(componentsOf(A2UI_AGENT_EXAMPLES[2])).toEqual(expect.arrayContaining(['Table', 'Chart']))
    const decoded = a2uiAgentFormat.decode(A2UI_AGENT_EXAMPLES[2])
    if (!decoded.ok) throw new Error(decoded.errors.join('; '))
    const item = decoded.items[0] as { args: { messages: unknown[] } }
    const surface: UiItem = {
      type: 'ui',
      component: 'a2ui',
      version: 1,
      props: { messages: item.args.messages },
      fallbackText: '',
    } as UiItem
    expect(answerContent([surface])).toMatchObject({
      kinds: ['chart', 'table'],
      chartRepeatsTable: false,
    })
  })

  it('the how-to example shows numbered steps as a List of Cards', () => {
    expect(componentsOf(A2UI_AGENT_EXAMPLES[3])).toEqual(expect.arrayContaining(['List', 'Card']))
    expect(A2UI_AGENT_EXAMPLES[3]).toMatch(/n: 1,.*n: 2,.*n: 3,/)
    expect(A2UI_AGENT_EXAMPLES[3]).toContain('${n}.')
  })

  it('rule 1 adds a chart to a table only when the chart shows something the table does not', () => {
    expect(A2UI_AGENT_OVERLAY_RULES[0]).not.toContain('a table with a chart to compare')
    expect(A2UI_AGENT_OVERLAY_RULES[0]).toContain(
      'a table to compare, with a chart only when it shows something the table does not (a trend over time, shares of a whole)'
    )
    expect(A2UI_AGENT_OVERLAY_RULES[0]).toContain('numbered steps for a how-to')
  })

  it('keeps the format prompt under 26,000 characters, about 6.9k Gemini tokens at the measured 3.78 characters per token', () => {
    expect(a2uiAgentFormat.prompt([]).length).toBeLessThan(26_000)
  })

  it('a Diagram that breaks a corgi rule → the surface decodes and reports the one failed component', () => {
    const source = [
      'surface("answer")',
      'root = Column([intro, flow])',
      'intro = Text("Before")',
      'flow = Diagram("flowchart", "Dup", _, [{id: "a", label: "A"}, {id: "a", label: "B"}], [{from: "a", to: "a"}])',
    ].join('\n')
    expect(a2uiAgentFormat.decode(source)).toMatchObject({
      ok: true,
      items: [{ component: 'a2ui' }],
      componentFailures: [{ component: 'Diagram', rule: 'diagram.unique_ids' }],
    })
  })

  it('a Table that breaks a corgi rule still fails the whole surface: only Diagram, Sequence and Flashcards degrade', () => {
    const source = [
      'surface("answer")',
      'root = Column([intro, t])',
      'intro = Text("Before")',
      't = Table("T", [], [])',
    ].join('\n')
    expect(a2uiAgentFormat.decode(source)).toMatchObject({ ok: false, code: 'invalid' })
  })

  it('a valid surface reports no failed component', () => {
    const decoded = a2uiAgentFormat.decode(A2UI_AGENT_EXAMPLES[2])
    expect(decoded).toMatchObject({ ok: true })
    expect(decoded).not.toHaveProperty('componentFailures')
  })

  it('express fixture form-binding.txt → ok with a data model and a Button event action', () => {
    const decoded = a2uiAgentFormat.decode(fixture('form-binding'))
    expect(decoded.ok).toBe(true)
    if (!decoded.ok) return
    expect(decoded.items).toHaveLength(1)
    const [item] = decoded.items
    expect(item.component).toBe('a2ui')
    const text = JSON.stringify(item.args)
    expect(text).toContain('"dataModel":{"form":{"budget":["moderate"],"pace":3}}')
    expect(text).toContain('"event":{"name":"plan_trip"')
    expect(a2uiSummary((item.args as { messages: unknown[] }).messages)).toContain(
      'Budget\n- Low\n- Moderate'
    )
  })

  it.each([
    ['image', 'unknown_component', /Image/],
    ['video', 'unknown_component', /Video/],
    ['http-link', 'invalid', /https/],
    ['components-121', 'too_many', /120/],
    ['check', 'invalid', /check/i],
    ['missing-child', 'unresolved', /"b"/],
    ['syntax', 'syntax', /./],
  ])('%s.txt → %s', (name, code, error) => {
    const failure = decodeFailure(fixture(name))
    expect(failure.code).toBe(code)
    expect(failure.errors.join('\n')).toMatch(error)
  })

  it('rejects an empty block', () => {
    expect(decodeFailure('  \n').code).toBe('empty')
  })

  it('rejects a block over 96 KiB as too_large', () => {
    expect(decodeFailure('x'.repeat(97 * 1024)).code).toBe('too_large')
  })

  it.each([
    'root = ',
    'root = Column([',
    '"""',
    'surface("a")\nsurface("b")\nroot = Text("x")',
    'deleteSurface("main")',
    '$/a = {b: [1, {c: null}]}\nroot = Text($/a/b)',
    'root = Text(formatString("${/x}"))\n$/x = 1',
    'root = Column([Text("a"), Column([Card(Text("b"))])])',
    'root = List(_template($/rows, row))\nrow = Text($name)',
    'root = Button(Text("x"), "primary", openUrl($/u))',
    'root = Text(@index())',
  ])('never throws for %j', (source) => {
    expect(() => a2uiAgentFormat.decode(source)).not.toThrow()
  })
})

describe('the summary of the templated shop-list example', () => {
  it('keeps each shop link resolved from the template item', () => {
    const decoded = a2uiAgentFormat.decode(A2UI_AGENT_EXAMPLES[1])
    if (!decoded.ok) throw new Error(decoded.errors.join('; '))
    const item = decoded.items[0] as { args: { messages: unknown[] } }
    const summary = a2uiSummary(item.args.messages)
    expect(summary).toContain('[Map](https://maps.example.com/menbaka)')
    expect(summary).toContain('[Map](https://maps.example.com/asahi)')
  })
})

describe('the text version decode hands back (Codex 5055777997)', () => {
  const rows = [
    'surface("answer")',
    'root = Column([intro, items])',
    '$/rows = [{summary: "Menbaka: rich shoyu"}, {summary: "Asahi: light shio"}]',
    'items = List(_template($/rows, row))',
    'row = Text("$summary")',
  ]

  it('is built from the bound surface when a rejected link elsewhere fails the block', () => {
    const decoded = a2uiAgentFormat.decode(
      [...rows, 'intro = Text("Two shops, see [map](http://maps.example.com).")'].join('\n')
    )
    expect(decoded).toMatchObject({ ok: false, code: 'invalid' })
    const text = decoded.textVersion?.() ?? ''
    expect(text).toContain('Menbaka: rich shoyu')
    expect(text).toContain('Asahi: light shio')
    expect(text).not.toContain('$summary')
  })

  it('is built from the bound surface when the block decodes, for a later render refusal', () => {
    const decoded = a2uiAgentFormat.decode([...rows, 'intro = Text("Two shops.")'].join('\n'))
    expect(decoded.ok).toBe(true)
    expect(decoded.textVersion?.()).toBe('Two shops.\n\nMenbaka: rich shoyu\n\nAsahi: light shio')
  })

  it('is empty, not missing, when the block does not compile', () => {
    const decoded = a2uiAgentFormat.decode('surface("answer")\nroot = Column([[[')
    expect(decoded.ok).toBe(false)
    expect(decoded.textVersion?.()).toBe('')
  })

  it('replaces the separate summarize hook', () => {
    expect(a2uiAgentFormat).not.toHaveProperty('summarize')
  })
})

describe('a2uiAgentFormat.decode: a quoted $name in a template', () => {
  const source = (body: string) =>
    [
      'root = Card(col)',
      'col = Column([items])',
      '$/rows = [{title: "A", summary: "Sum A"}]',
      'items = List(_template($/rows, row))',
      `row = ${body}`,
    ].join('\n')
  const createdSurface = z.object({
    createSurface: z.object({ components: z.array(z.looseObject({ id: z.string() })) }),
  })
  const rowOf = (decoded: ReturnType<typeof a2uiAgentFormat.decode>) => {
    if (!decoded.ok) throw new Error(decoded.errors.join('; '))
    const item = decoded.items[0]
    if (item?.component !== 'a2ui') throw new Error('expected one A2UI item')
    const { components } = createdSurface.parse(item.args.messages[0]).createSurface
    return components.find((c) => c.id === 'row')
  }

  it('binds Text("$summary") when the items have summary, the same as Text($summary)', () => {
    expect(rowOf(a2uiAgentFormat.decode(source('Text("$summary")')))).toEqual(
      rowOf(a2uiAgentFormat.decode(source('Text($summary)')))
    )
  })

  it('rejects Text("$author") as invalid when the items have no author', () => {
    expect(a2uiAgentFormat.decode(source('Text("$author")'))).toMatchObject({
      ok: false,
      code: 'invalid',
      errors: [expect.stringContaining('"$author"')],
    })
  })
})

describe('a2uiAgentFormat.decode: limits before normalization', () => {
  const LEVELS = 7
  const WIDE = 10
  const deepSource = () => {
    const lines = ['root = Card(c0)', '$/rows = [{summary: "A"}, {summary: "B"}, {summary: "C"}]']
    for (let level = 0; level < LEVELS; level++) {
      const lists = Array.from({ length: WIDE }, (_, i) => `l${level}_${i}`)
      lines.push(`c${level} = Column([${lists.join(', ')}])`)
      for (const list of lists) lines.push(`${list} = List(_template($/rows, c${level + 1}))`)
    }
    lines.push(`c${LEVELS} = Text("$summary")`)
    return lines.join('\n')
  }

  it('rejects a 7-level, 10-wide template graph as too many, quickly', () => {
    const started = performance.now()
    expect(a2uiAgentFormat.decode(deepSource())).toMatchObject({ ok: false, code: 'too_many' })
    expect(performance.now() - started).toBeLessThan(1000)
  })
})

describe('a2uiAgentFormat.decode: links inside code are not links', () => {
  const surface = (text: string) =>
    `surface("answer")\nroot = Column([t])\nt = Text(${JSON.stringify(text)})`

  it('accepts a custom-scheme redirect URI in inline code, as an OAuth answer writes it', () => {
    expect(
      a2uiAgentFormat.decode(surface('Register `redirect_uri=myapp://callback` in the console.'))
    ).toMatchObject({ ok: true })
  })

  it('accepts any scheme inside a fenced code block', () => {
    const text = 'Then:\n```\nGET myapp://callback?code=abc\nhttp://localhost:8080/token\n```'
    expect(a2uiAgentFormat.decode(surface(text))).toMatchObject({ ok: true })
  })

  it('accepts any scheme inside a tilde fence', () => {
    const text = 'Config:\n~~~\nredirect: myapp://callback\n~~~'
    expect(a2uiAgentFormat.decode(surface(text))).toMatchObject({ ok: true })
  })

  it('accepts a longer backtick run holding a backtick', () => {
    expect(a2uiAgentFormat.decode(surface('Use ``myapp://cb?x=`y` `` here.'))).toMatchObject({
      ok: true,
    })
  })

  it('still rejects a custom-scheme URL written as plain text', () => {
    expect(decodeFailure(surface('Open myapp://callback now.'))).toMatchObject({
      code: 'invalid',
      errors: ['Links must be https URLs: myapp://callback'],
    })
  })

  it('still rejects an http markdown link next to inline code', () => {
    expect(decodeFailure(surface('Set `x`, see [docs](http://example.com).'))).toMatchObject({
      code: 'invalid',
      errors: ['Links must be https URLs: http://example.com'],
    })
  })

  it('still rejects a link after an unclosed backtick', () => {
    expect(decodeFailure(surface('A stray ` then http://example.com'))).toMatchObject({
      code: 'invalid',
    })
  })
})
