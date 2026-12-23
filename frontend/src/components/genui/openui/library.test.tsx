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
  it('has the same JSON schema as the backend library', () => {
    expect(openUiLibrary.toJSONSchema()).toEqual(checkedIn)
  })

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
    ['FollowUpItem', `root = Card([FollowUpBlock([FollowUpItem("${LINKS}")])])`],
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
})
