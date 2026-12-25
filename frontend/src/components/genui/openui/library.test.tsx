import { describe, expect, it } from 'vitest'
import { render, screen } from '@testing-library/react'
import { Renderer } from '@openuidev/react-lang'
import checkedIn from '../../../ui/openui-library.schema.json'
import { openUiLibrary } from './library'

function show(source: string) {
  return render(<Renderer library={openUiLibrary} response={source} isStreaming={false} />)
}

function anchors(container: HTMLElement) {
  return Array.from(container.querySelectorAll('a')).map((a) => ({
    href: a.getAttribute('href'),
    referrerPolicy: a.getAttribute('referrerpolicy'),
    rel: a.getAttribute('rel'),
  }))
}

const LINKS = '[Shop](https://shop.example.com/a) and [Old](http://old.example.com/b)'

describe('openUiLibrary', () => {
  const CORGI = ['Diagram', 'Sequence', 'Flashcards']
  const generated = openUiLibrary.toJSONSchema() as typeof checkedIn
  const defs = (schema: typeof checkedIn) => schema.$defs as Record<string, Record<string, unknown>>

  it('has the same JSON schema as the backend library for its own components', () => {
    const without = (schema: typeof checkedIn) => ({
      ...schema,
      $defs: Object.fromEntries(
        Object.entries(defs(schema)).filter(([name]) => !CORGI.includes(name))
      ),
    })
    expect(without(generated)).toEqual(without(checkedIn))
    expect(Object.keys(defs(generated)).sort()).toEqual(Object.keys(defs(checkedIn)).sort())
  })

  it('shows a short option as its label alone, and a description only when the model gives one', () => {
    const { container } = show(
      [
        'root = Card([form])',
        'form = Form("trip", Buttons([Button("Go")]), [pace])',
        'pace = FormControl("Pace", RadioGroup("pace", [RadioItem("Relaxed", "relaxed"), RadioItem("Packed", "packed", "As much as possible")]))',
      ].join('\n')
    )
    expect(screen.getByText('Relaxed')).toBeInTheDocument()
    expect(screen.getByText('As much as possible')).toBeInTheDocument()
    expect(container.textContent).not.toContain('relaxed')
  })

  it('numbers steps once, dropping a number the model repeated in the title', () => {
    const { container } = show(
      [
        'root = Card([steps])',
        'steps = Steps([StepsItem("1. Create it", "Run `python3 -m venv .venv`"), StepsItem("2) Activate it", "Run `source .venv/bin/activate`")])',
      ].join('\n')
    )
    expect(screen.getByText('Create it')).toBeInTheDocument()
    expect(screen.getByText('Activate it')).toBeInTheDocument()
    expect(container.querySelector('code')?.textContent).toBe('python3 -m venv .venv')
  })

  it.each(CORGI)(
    'reads %s arguments in the backend order and with the same required ones',
    (name) => {
      const shape = (def: Record<string, unknown>) => ({
        names: Object.keys(def.properties as object),
        required: def.required,
      })
      expect(shape(defs(generated)[name])).toEqual(shape(defs(checkedIn)[name]))
    }
  )

  it.each([
    ['TextContent', `root = Card([TextContent("${LINKS}")])`],
    ['MarkDownRenderer', `root = Card([MarkDownRenderer("${LINKS}")])`],
    ['Callout', `root = Card([Callout("info", "Note", "${LINKS}")])`],
    ['Steps', `root = Card([Steps([StepsItem("First", "${LINKS}")])])`],
  ])('%s links only to https, with no referrer, and shows the domain', (_name, source) => {
    const { container } = show(source)
    expect(anchors(container)).toEqual([
      {
        href: 'https://shop.example.com/a',
        referrerPolicy: 'no-referrer',
        rel: 'noopener noreferrer',
      },
    ])
    expect(container.textContent).toContain('Old')
    expect(container.textContent).toContain('shop.example.com')
  })

  it.each([
    ['CardHeader', `root = Card([CardHeader("${LINKS}", "${LINKS}")])`],
    ['ListItem', `root = Card([ListBlock([ListItem("${LINKS}", "${LINKS}")])])`],
    ['Tag', `root = Card([TagBlock(["${LINKS}"])])`],
    ['Col', `root = Card([Table([Col("${LINKS}", ["${LINKS}"])])])`],
    ['TabItem', `root = Card([Tabs([TabItem("t", "${LINKS}", [TextContent("x")])])])`],
    [
      'AccordionItem',
      `root = Card([Accordion([AccordionItem("a", "${LINKS}", [TextContent("x")])])])`,
    ],
    [
      'FormControl',
      `root = Card([Form("f", Buttons([Button("${LINKS}")]), [FormControl("${LINKS}", Input("n", "${LINKS}"), "${LINKS}")])])`,
    ],
    [
      'Card sources',
      `root = Card([TextContent("x")], [{title: "${LINKS}", sourceName: "${LINKS}"}])`,
    ],
  ])('%s has no link that skips the link policy', (_name, source) => {
    const { container } = show(source)
    expect(container.textContent).toContain('Shop')
    for (const anchor of anchors(container)) {
      expect(anchor).toEqual({
        href: 'https://shop.example.com/a',
        referrerPolicy: 'no-referrer',
        rel: 'noopener noreferrer',
      })
    }
  })

  it('renders markdown without math', () => {
    const { container } = show('root = Card([TextContent("Area: $$x^2$$")])')
    expect(container.textContent).toContain('$$x^2$$')
    expect(container.querySelector('.katex')).toBeNull()
  })

  it('renders Diagram, Sequence and Flashcards with corgi cards', () => {
    show(
      [
        'root = Card([d, s, f])',
        'd = Diagram("flowchart", "Flow", null, [{id: "a", label: "Start"}, {id: "b", label: "End"}], [{from: "a", to: "b"}])',
        's = Sequence("Calls", [{id: "c", label: "Client"}, {id: "v", label: "Server"}], [{from: "c", to: "v", label: "GET /"}])',
        'f = Flashcards("Deck", [{front: "get up", back: "rise"}])',
      ].join('\n')
    )
    expect(screen.getByTestId('diagram-card')).toBeInTheDocument()
    expect(screen.getByTestId('sequence-card')).toBeInTheDocument()
    expect(screen.getByTestId('flashcards-card')).toBeInTheDocument()
  })

  it('shows a Diagram that breaks a rule as its notice and outline, and the rest of the card', () => {
    show(
      [
        'root = Card([t, d])',
        't = TextContent("Before")',
        'd = Diagram("flowchart", "Dup", null, [{id: "a", label: "A"}, {id: "a", label: "B"}], [{from: "a", to: "a"}])',
      ].join('\n')
    )
    expect(screen.getByText('Before')).toBeInTheDocument()
    const failure = screen.getByTestId('corgi-failure')
    expect(failure).toHaveTextContent("This diagram couldn't be shown.")
    expect(failure).toHaveTextContent('Dup')
    expect(failure.querySelectorAll('li').length).toBeGreaterThan(0)
    expect(screen.queryByTestId('diagram-card')).toBeNull()
  })

  it('shows only the notice when nothing in the failed component is readable', () => {
    show('root = Card([f])\nf = Flashcards("Deck", [])')
    const failure = screen.getByTestId('corgi-failure')
    expect(failure).toHaveTextContent("These flashcards couldn't be shown.")
    expect(failure.querySelectorAll('li')).toHaveLength(0)
  })

  it('makes no link clickable in the outline of a failed component unless it is https', () => {
    show(
      'root = Card([d])\nd = Diagram("flowchart", "Dup", null, [{id: "a", label: "see http://old.example.com/a"}, {id: "a", label: "B"}], [{from: "a", to: "a"}])'
    )
    const failure = screen.getByTestId('corgi-failure')
    expect(failure).toHaveTextContent('see http://old.example.com/a')
    expect(failure.querySelector('a')).toBeNull()
  })
})
