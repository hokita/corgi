import { readFileSync } from 'node:fs'
import { resolve } from 'node:path'
import { describe, expect, it } from 'vitest'
import generatedPrompt from './openui-library.prompt.json'
import {
  LIBRARY_EXAMPLES,
  LIBRARY_OVERLAY_RULES,
  MAX_OPENUI_LIBRARY_STATEMENTS,
  openUILibraryFormat,
} from './openuiLibrary'

function fixture(name: string): string {
  return readFileSync(resolve(__dirname, 'fixtures/openui-library', name), 'utf8')
}

function decode(source: string) {
  return openUILibraryFormat.decode(source)
}

describe('openUILibraryFormat.prompt', () => {
  it('prompt is the generated library prompt plus 3 overlay rules and contains no "ENTIRE response"', () => {
    const prompt = openUILibraryFormat.prompt([])
    expect(prompt).toContain(generatedPrompt)
    expect(LIBRARY_OVERLAY_RULES).toHaveLength(3)
    for (const rule of LIBRARY_OVERLAY_RULES) expect(prompt).toContain(rule)
    expect(prompt).not.toContain('ENTIRE response')
  })

  it('rule 1 adds a chart to a table only when the chart shows something the table does not', () => {
    expect(LIBRARY_OVERLAY_RULES[0]).toContain(
      'a table to compare, with a chart only when it shows something the table does not (a trend over time, shares of a whole)'
    )
  })

  it('has no example with a chart, so no example can teach a chart that repeats a table', () => {
    for (const example of LIBRARY_EXAMPLES) expect(example).not.toMatch(/(Bar|Line|Pie)Chart\(/)
  })

  it('never mentions FollowUpBlock or FollowUpItem, in rules, examples or the library', () => {
    expect(openUILibraryFormat.prompt([])).not.toContain('FollowUp')
  })

  it('decodes a FollowUpBlock the model writes anyway, instead of rejecting the block', () => {
    const source = [
      'root = Card([header, more])',
      'header = CardHeader("Ramen near Kyoto Station")',
      'more = FollowUpBlock([FollowUpItem("Which one is vegetarian-friendly?")])',
    ].join('\n')
    expect(decode(source)).toMatchObject({ ok: true, items: [{ component: 'openui' }] })
  })

  it('carries two worked examples that decode', () => {
    expect(LIBRARY_EXAMPLES).toHaveLength(2)
    for (const example of LIBRARY_EXAMPLES) {
      expect(openUILibraryFormat.prompt([])).toContain(example)
      expect(decode(example)).toMatchObject({ ok: true })
    }
  })

  it('the form example keeps radio options short: a label and a value, no description', () => {
    const radios = LIBRARY_EXAMPLES[1].match(/RadioItem\([^)]*\)/g) ?? []
    expect(radios.length).toBeGreaterThan(0)
    for (const radio of radios) expect(radio.split('", "')).toHaveLength(2)
  })

  it('decodes an option with a description given last, when the model adds one on purpose', () => {
    const source = [
      'root = Card([form])',
      'form = Form("trip", Buttons([Button("Go")]), [pace])',
      'pace = FormControl("Pace", RadioGroup("pace", [RadioItem("Relaxed", "relaxed", "2-3 sights a day")]))',
    ].join('\n')
    expect(decode(source)).toMatchObject({ ok: true })
  })

  it('does not depend on the classic component list', () => {
    expect(openUILibraryFormat.prompt(['table'])).toBe(openUILibraryFormat.prompt([]))
  })

  it('teaches the Diagram and Sequence id rule and the one start node of a state diagram', () => {
    const prompt = openUILibraryFormat.prompt([])
    const signature = (name: string) =>
      prompt.split('\n').find((line) => line.startsWith(`${name}(`)) ?? ''
    expect(signature('Diagram')).toContain('nodes[].id uses only lowercase letters, digits and _')
    expect(signature('Diagram')).toContain('a state diagram has at most one start node')
    expect(signature('Sequence')).toContain(
      'participants[].id uses only lowercase letters, digits and _'
    )
  })

  it('uses the openui-lang fence', () => {
    expect(openUILibraryFormat).toMatchObject({ mode: 'openui', fence: 'openui-lang' })
  })
})

describe('openUILibraryFormat.decode', () => {
  it.each(['card-form.txt', 'card-steps.txt', 'card-sources.txt'])(
    'fixture %s decodes ok as one openui item',
    (name) => {
      const source = fixture(name)
      expect(decode(source)).toEqual({
        ok: true,
        items: [{ component: 'openui', args: { source } }],
        textVersion: expect.any(Function),
      })
    }
  )

  it('Image(...) → unknown_component', () => {
    expect(decode('root = Card([Image("Kyoto", "https://example.com/a.png")])')).toMatchObject({
      ok: false,
      code: 'unknown_component',
    })
  })

  it('Modal(...) → unknown_component', () => {
    expect(decode('root = Card([Modal("Title", [TextContent("x")])])')).toMatchObject({
      ok: false,
      code: 'unknown_component',
    })
  })

  it('Button with @OpenUrl("http://x") → invalid (link policy)', () => {
    expect(
      decode('root = Card([b])\nb = Buttons([Button("Go", @OpenUrl("http://x"))])')
    ).toMatchObject({
      ok: false,
      code: 'invalid',
    })
  })

  it('@OpenUrl inside Action([...]) is checked too', () => {
    const source =
      'root = Card([b])\nb = Buttons([Button("Go", Action([@ToAssistant("Opened"), @OpenUrl("javascript:alert(1)")]))])'
    expect(decode(source)).toMatchObject({ ok: false, code: 'invalid' })
  })

  it('@OpenUrl with a computed URL → invalid', () => {
    const source =
      'root = Card([b])\nb = Buttons([Button("Go", @OpenUrl("https://a.example/" + "b"))])'
    expect(decode(source)).toMatchObject({ ok: false, code: 'invalid' })
  })

  it('Card sources with an http url → invalid (link policy)', () => {
    const source =
      'root = Card([TextContent("x")], [{title: "a", sourceName: "b", url: "http://example.com"}])'
    expect(decode(source)).toMatchObject({ ok: false, code: 'invalid' })
  })

  it('an Input whose rules ask for a URL (rules.url: true) decodes', () => {
    const source = [
      'root = Card([form])',
      'form = Form("site", buttons, [FormControl("Website", Input("site", "https://", "url", {required: true, url: true}))])',
      'buttons = Buttons([Button("Send", @ToAssistant("Check my site"))])',
    ].join('\n')
    expect(decode(source)).toMatchObject({ ok: true })
  })

  it('$state and @Set → binding_unsupported', () => {
    const source = '$open = false\nroot = Card([b])\nb = Buttons([Button("Go", @Set($open, true))])'
    expect(decode(source)).toMatchObject({ ok: false, code: 'binding_unsupported' })
  })

  it('Query → binding_unsupported', () => {
    const source = 'q = Query("search", {})\nroot = Card([TextContent("x")])'
    expect(decode(source)).toMatchObject({ ok: false, code: 'binding_unsupported' })
  })

  it(`${MAX_OPENUI_LIBRARY_STATEMENTS + 1} statements → too_many`, () => {
    const names = Array.from({ length: MAX_OPENUI_LIBRARY_STATEMENTS }, (_, i) => `t${i}`)
    const source = [
      `root = Card([${names.join(', ')}])`,
      ...names.map((name) => `${name} = TextContent("${name}")`),
    ].join('\n')
    expect(decode(source)).toMatchObject({ ok: false, code: 'too_many' })
  })

  it(`${MAX_OPENUI_LIBRARY_STATEMENTS} statements decode`, () => {
    const names = Array.from({ length: MAX_OPENUI_LIBRARY_STATEMENTS - 1 }, (_, i) => `t${i}`)
    const source = [
      `root = Card([${names.join(', ')}])`,
      ...names.map((name) => `${name} = TextContent("${name}")`),
    ].join('\n')
    expect(decode(source)).toMatchObject({ ok: true })
  })

  it('an unfinished block → syntax', () => {
    expect(decode('root = Card([TextContent("x"')).toMatchObject({ ok: false, code: 'syntax' })
  })

  it('a statement that nothing uses → syntax', () => {
    expect(decode('root = Card([TextContent("x")])\norphan = TextContent("y")')).toMatchObject({
      ok: false,
      code: 'syntax',
    })
  })

  it('a root that is not a Card → syntax', () => {
    expect(decode('root = TextContent("x")')).toMatchObject({ ok: false, code: 'syntax' })
  })

  it('an empty Card → empty', () => {
    expect(decode('root = Card([])')).toMatchObject({ ok: false, code: 'empty' })
  })

  it('a Diagram that breaks corgi rules (duplicate node ids) → the block decodes and reports the one failed component, even inside Tabs', () => {
    const diagram =
      'Diagram("flowchart", "Dup", null, [{id: "a", label: "A"}, {id: "a", label: "B"}], [{from: "a", to: "a"}])'
    for (const source of [
      `root = Card([TextContent("Before"), ${diagram}])`,
      `root = Card([t])\nt = Tabs([TabItem("x", "X", [${diagram}])])`,
    ]) {
      expect(decode(source)).toMatchObject({
        ok: true,
        items: [{ component: 'openui', args: { source } }],
        componentFailures: [{ component: 'Diagram', rule: 'diagram.unique_ids' }],
      })
    }
  })

  it('a valid program reports no failed component', () => {
    const decoded = decode('root = Card([TextContent("Hi")])')
    expect(decoded).toMatchObject({ ok: true })
    expect(decoded).not.toHaveProperty('componentFailures')
  })

  it('a Diagram whose props are not even objects still fails only that component', () => {
    expect(
      decode('root = Card([TextContent("Before"), Diagram("flowchart", "T", null, [], [])])')
    ).toMatchObject({
      ok: true,
      componentFailures: [{ component: 'Diagram' }],
    })
  })

  it('decodes the production BFF diagram: a flowchart with two client start nodes', () => {
    expect(decode(fixture('bff-two-clients-diagram.oui'))).toMatchObject({ ok: true })
  })

  it('a program over MAX_UI_PROPS_BYTES (64 KiB) → too_large: one program is one part', () => {
    const source = `root = Card([TextContent("${'x'.repeat(65 * 1024)}")])`
    expect(decode(source)).toMatchObject({ ok: false, code: 'too_large' })
  })

  it('a block over 96 KiB → too_large', () => {
    const source = `root = Card([TextContent("${'x'.repeat(100 * 1024)}")])`
    expect(decode(source)).toMatchObject({ ok: false, code: 'too_large' })
  })
})

describe('the text version openUILibraryFormat.decode hands back', () => {
  it('summarises the same parse result, on failure and on success', () => {
    const broken =
      'root = Card([h, clip])\nh = CardHeader("Shops")\nclip = Video("https://v.example/a")'
    const failed = openUILibraryFormat.decode(broken)
    expect(failed).toMatchObject({ ok: false, code: 'unknown_component' })
    expect(failed.textVersion?.()).toBe('Shops')
    const fine = openUILibraryFormat.decode('root = Card([CardHeader("Shops")])')
    expect(fine.ok).toBe(true)
    expect(fine.textVersion?.()).toBe('Shops')
  })

  it('is empty, not missing, for a block too large to parse', () => {
    const decoded = openUILibraryFormat.decode(
      `root = Card([TextContent("${'x'.repeat(70 * 1024)}")])`
    )
    expect(decoded.ok).toBe(false)
    expect(decoded.textVersion?.()).toBe('')
  })

  it('replaces the separate summarize hook', () => {
    expect(openUILibraryFormat).not.toHaveProperty('summarize')
  })
})
