import { readFileSync } from 'node:fs'
import { resolve } from 'node:path'
import { describe, expect, it } from 'vitest'
import {
  openUIBlockNames,
  openUIComponentNames,
  openUISummary,
  blockingParseErrors,
  parseOpenUI,
  parseProblems,
  unknownComponentFailure,
} from './openuiProgram'
import {
  diagramFallbackText,
  flashcardsFallbackText,
  sequenceFallbackText,
  validateDiagram,
  validateFlashcards,
  validateSequence,
} from '../shared/catalog'

function fixture(name: string): string {
  return readFileSync(resolve(__dirname, 'fixtures/openui-library', name), 'utf8')
}

describe('parseProblems', () => {
  function problemsOf(source: string): string[] {
    const result = parseOpenUI(source)
    if (!result) throw new Error('the source did not parse')
    return parseProblems(result)
  }

  it('names a reference that is never defined and a definition that is never used', () => {
    const problems = problemsOf('root = Card([title])\nspare = TextContent("x")')
    expect(problems).toContain('title is used but never defined.')
    expect(problems).toContain('spare is defined but never used.')
  })

  it('reports nothing for a complete program', () => {
    expect(problemsOf('root = Card([TextContent("Hi")])')).toEqual([])
  })
})

describe('unknownComponentFailure', () => {
  function errorsOf(source: string) {
    const result = parseOpenUI(source)
    if (!result) throw new Error('the source did not parse')
    return blockingParseErrors(result)
  }

  it('fails with the parser messages when a component is unknown', () => {
    const errors = errorsOf('root = Card([Video("x")])')
    const issues = [{ rule: 'openui.unknown-component' }]
    expect(unknownComponentFailure(errors, issues)).toEqual({
      ok: false,
      code: 'unknown_component',
      errors: errors.map((error) => error.message),
      issues,
    })
  })

  it('returns nothing when every component is known', () => {
    expect(unknownComponentFailure(errorsOf('root = Card([TextContent("Hi")])'))).toBeUndefined()
  })
})

describe('openUISummary', () => {
  it('lists the visible text of the program, not its ids or syntax', () => {
    const summary = openUISummary(fixture('card-form.txt'))
    expect(summary).toContain('Plan Your 3-Day Kyoto Trip')
    expect(summary).toContain('Budget Level')
    expect(summary).toContain('Moderate')
    expect(summary).toContain('Submit Trip Details')
    expect(summary).not.toContain('kyoto_trip_form')
    expect(summary).not.toContain('RadioGroup')
    expect(summary).not.toContain('budgetRadio')
  })

  it('keeps table cells and source titles', () => {
    const summary = openUISummary(fixture('card-sources.txt'))
    expect(summary).toContain('Cable-knit gloves')
    expect(summary).toContain('1980')
    expect(summary).toContain('Gloves for men')
  })

  it('keeps https link destinations as markdown links', () => {
    const summary = openUISummary(fixture('card-sources.txt'))
    expect(summary).toContain('[Open Rakuten](https://search.rakuten.co.jp/search/mall/gloves/)')
    expect(summary).toContain('[Gloves for men](https://item.rakuten.co.jp/example/gloves/)')
    expect(summary).toContain('Show leather gloves')
  })

  it('links a ListItem action by its action label, inside Action([...]) too', () => {
    const source = [
      'root = Card([list])',
      'list = ListBlock([ListItem("Menbaka", "Fire ramen", "Open map", Action([@ToAssistant("Opened"), @OpenUrl("https://maps.example.com/m")]))])',
    ].join('\n')
    expect(openUISummary(source).split('\n\n')).toEqual([
      'Menbaka',
      'Fire ramen',
      '[Open map](https://maps.example.com/m)',
    ])
  })

  it('drops link destinations that are not https and keeps their text', () => {
    const source = [
      'root = Card([b], [{title: "Old page", sourceName: "x", url: "http://example.com"}])',
      'b = Buttons([Button("Go", @OpenUrl("javascript:alert(1)"))])',
    ].join('\n')
    const summary = openUISummary(source)
    expect(summary).toContain('Go')
    expect(summary).toContain('Old page')
    expect(summary).not.toContain('](')
    expect(summary).not.toContain('javascript')
    expect(summary).not.toContain('http://')
  })

  it('escapes brackets in link text and parentheses in the URL', () => {
    const source =
      'root = Card([b])\nb = Buttons([Button("[a] b", @OpenUrl("https://e.example/x_(y)"))])'
    expect(openUISummary(source)).toBe('[\\[a\\] b](https://e.example/x_%28y%29)')
  })

  it('cuts at a whole line so no link is left half-written', () => {
    const names = Array.from({ length: 40 }, (_, i) => `b${i}`)
    const source = [
      `root = Card([${names.join(', ')}])`,
      ...names.map(
        (name) =>
          `${name} = Buttons([Button("Shop ${name}", @OpenUrl("https://shop.example.com/${name}/${'p'.repeat(40)}"))])`
      ),
    ].join('\n')
    const summary = openUISummary(source)
    expect(summary.length).toBeLessThanOrEqual(2000)
    const lines = summary.split('\n\n')
    expect(lines[lines.length - 1]).toBe('…')
    for (const line of lines.slice(0, -1))
      expect(line).toMatch(/^\[Shop b\d+\]\(https:\/\/[^)]+\)$/)
  })

  it('names each series of a multi-series chart', () => {
    const source = [
      'root = Card([chart])',
      'chart = BarChart(["Tokyo", "Osaka"], [rent, change], "grouped", "City", "JPY", 300)',
      'rent = Series("Rent", [152000, 98000])',
      'change = Series("Change", [4.5, null])',
    ].join('\n')
    expect(openUISummary(source).split('\n\n')).toEqual([
      'Tokyo',
      'Osaka',
      'Rent: 152000, 98000',
      'Change: 4.5, –',
      'City',
      'JPY',
    ])
  })

  it('names each slice of a pie chart', () => {
    const source = 'root = Card([PieChart(["Rent", "Food"], [98000, 52000], "donut")])'
    expect(openUISummary(source).split('\n\n')).toEqual(['Rent: 98000', 'Food: 52000'])
  })

  it('names the one series of a single-series chart', () => {
    expect(openUISummary('root = Card([BarChart(["Q1"], [Series("Sales", [1])])])')).toBe(
      'Q1\n\nSales: 1'
    )
  })

  it("uses the Tools-mode fallback text for corgi's Diagram, Sequence and Flashcards", () => {
    const diagram = validateDiagram({
      kind: 'flowchart',
      title: 'Sign-in',
      direction: null,
      nodes: [
        { id: 'app', label: 'App', shape: null, tone: null },
        { id: 'auth', label: 'Auth server', shape: null, tone: null },
      ],
      edges: [{ from: 'app', to: 'auth', label: 'code + verifier' }],
      caption: null,
    })
    const sequence = validateSequence({
      title: 'Token exchange',
      participants: [
        { id: 'client', label: 'Client' },
        { id: 'auth', label: 'Auth server' },
      ],
      messages: [
        { from: 'client', to: 'auth', label: 'POST /token', style: null },
        { from: 'auth', to: 'client', label: 'Access token', style: 'reply' },
      ],
      caption: null,
    })
    const deck = validateFlashcards({
      title: 'get',
      cards: [{ front: 'get up', back: 'rise from bed', note: null, tag: null }],
    })
    if (!diagram.ok || !sequence.ok || !deck.ok) throw new Error('fixture props are invalid')
    const source = [
      'root = Card([d, s, f])',
      'd = Diagram("flowchart", "Sign-in", null, [{id: "app", label: "App"}, {id: "auth", label: "Auth server"}], [{from: "app", to: "auth", label: "code + verifier"}])',
      's = Sequence("Token exchange", [{id: "client", label: "Client"}, {id: "auth", label: "Auth server"}], [{from: "client", to: "auth", label: "POST /token"}, {from: "auth", to: "client", label: "Access token", style: "reply"}])',
      'f = Flashcards("get", [{front: "get up", back: "rise from bed"}])',
    ].join('\n')
    expect(openUISummary(source)).toBe(
      [
        diagramFallbackText(diagram.props),
        sequenceFallbackText(sequence.props),
        flashcardsFallbackText(deck.props),
      ].join('\n\n')
    )
  })

  it('keeps each item a markdown paragraph of its own, and a table in one piece', () => {
    const source = [
      'root = Card([h, t, more])',
      'h = CardHeader("Gloves", "Checked today")',
      't = Table([Col("Item", ["Cable-knit", "Leather"]), Col("Yen", [1000, 1980], "number")])',
      'more = FollowUpBlock([FollowUpItem("Which work with a phone?")])',
    ].join('\n')
    const paragraphs = openUISummary(source).split('\n\n')
    expect(paragraphs[0]).toBe('Gloves')
    expect(paragraphs[1]).toBe('Checked today')
    expect(paragraphs[2].split('\n')).toHaveLength(4)
    expect(paragraphs[2]).toMatch(/^\| Item \| Yen \|/)
    expect(paragraphs).toHaveLength(3)
  })

  it('turns links the link policy rejects into plain text, and keeps https links', () => {
    expect(
      openUISummary(
        'root = Card([TextContent("[Go](http://example.com), <myapp://x> and [Docs](https://docs.example.com/a)")])'
      )
    ).toBe('Go, myapp://x and [Docs](https://docs.example.com/a)')
  })

  it('summarises a Diagram that breaks a rule as its notice and outline, never its raw props', () => {
    const summary = openUISummary(
      [
        'root = Card([CardHeader("Flow"), d])',
        'd = Diagram("state", "Order states", null, [{id: "a", label: "Client A", shape: "start"}, {id: "b", label: "Client B", shape: "start"}, {id: "paid", label: "Paid", shape: "state"}], [{from: "a", to: "paid", label: "pay"}, {from: "b", to: "paid"}])',
      ].join('\n')
    )
    expect(summary.split('\n\n')).toEqual([
      'Flow',
      "This diagram couldn't be shown.",
      '**Order states**',
      ['1. Client A', '   - pay → Paid', '2. Client B', '   - → Paid', '3. Paid'].join('\n'),
    ])
    expect(summary).not.toContain('state\n')
    expect(summary).not.toContain('neutral')
  })

  it('is at most 2,000 characters', () => {
    const names = Array.from({ length: 60 }, (_, i) => `t${i}`)
    const source = [
      `root = Card([${names.join(', ')}])`,
      ...names.map((name) => `${name} = TextContent("${name} ${'word '.repeat(20)}")`),
    ].join('\n')
    expect(openUISummary(source).length).toBeLessThanOrEqual(2000)
    expect(openUISummary(source).endsWith('…')).toBe(true)
  })
})

describe('openUIComponentNames', () => {
  it('lists every component of the program in order', () => {
    expect(openUIComponentNames(fixture('card-sources.txt'))).toEqual([
      'Card',
      'CardHeader',
      'Table',
      'Col',
      'Col',
      'Buttons',
      'Button',
      'Button',
      'FollowUpBlock',
      'FollowUpItem',
    ])
  })

  it('is empty for a block that does not parse', () => {
    expect(openUIComponentNames('root = Card([')).toEqual([])
  })
})

describe('openUIBlockNames', () => {
  it('lists every component of a kind a Card, TabItem or AccordionItem can hold', () => {
    expect(openUIBlockNames(fixture('card-steps.txt'))).toEqual([
      'CardHeader',
      'Callout',
      'Steps',
      'Accordion',
      'TextContent',
      'Diagram',
      'FollowUpBlock',
    ])
  })

  it('leaves out the root Card and item-level components such as RadioItem', () => {
    const names = openUIBlockNames(fixture('card-form.txt'))
    expect(names).toEqual(['CardHeader', 'Form', 'Buttons', 'FollowUpBlock'])
  })
})
