import { cleanup, render, screen, fireEvent, within } from '@testing-library/react'
import { describe, it, expect, vi, afterEach } from 'vitest'
import UiPartView from './UiPartView'
import type { UiPart } from '../../types'
import { diagramMermaid } from '@shared-ui/catalog'
import type { DiagramProps } from '@shared-ui/catalog'

const flow: DiagramProps = {
  kind: 'flowchart',
  title: 'Deploy',
  direction: null,
  nodes: [
    { id: 'build', label: 'Build', shape: 'start', tone: null },
    { id: 'ok', label: 'Tests pass?', shape: 'decision', tone: null },
    { id: 'ship', label: 'Ship it', shape: 'end', tone: 'good' },
  ],
  edges: [
    { from: 'build', to: 'ok', label: null },
    { from: 'ok', to: 'ship', label: 'yes' },
    { from: 'ok', to: 'build', label: 'no' },
  ],
  caption: 'How a release goes out.',
}

function part(props: unknown, component = 'flowchart'): UiPart {
  return {
    id: 'p0',
    index: 0,
    type: 'ui',
    component,
    version: 1,
    props,
    fallbackText: '1. Fallback outline',
  }
}

afterEach(() => {
  vi.restoreAllMocks()
})

describe('DiagramCard', () => {
  it('draws the flowchart as an image named by its kind and title, one group per node', async () => {
    render(<UiPartView part={part(flow)} />)
    const image = await screen.findByRole('img', { name: 'Flowchart: Deploy' })
    const nodes = image.querySelectorAll('[data-node]')
    expect([...nodes].map((n) => n.getAttribute('data-node'))).toEqual(['build', 'ok', 'ship'])
    expect(within(image).getByText('Tests pass?')).toBeInTheDocument()
    expect(within(image).getByText('yes')).toBeInTheDocument()
    expect(screen.getByText('How a release goes out.')).toBeVisible()
  })

  it('shrinks the drawing to at most 75% of its size, then lets it scroll', async () => {
    render(<UiPartView part={part(flow)} />)
    const image = await screen.findByRole('img', { name: 'Flowchart: Deploy' })
    const width = Number(image.getAttribute('viewBox')!.split(' ')[2])
    expect(image.style.width).toBe('100%')
    expect(image.style.maxWidth).toBe(`${width}px`)
    expect(image.style.minWidth).toBe(`${width * 0.75}px`)
  })

  it('outlines a plain step in the accent colour', async () => {
    render(
      <UiPartView
        part={part({
          ...flow,
          nodes: [...flow.nodes, { id: 'step', label: 'Review', shape: 'step', tone: null }],
          edges: [...flow.edges, { from: 'ok', to: 'step', label: null }],
        })}
      />
    )
    const image = await screen.findByRole('img', { name: 'Flowchart: Deploy' })
    expect(image.querySelector('[data-node="step"] rect')).toHaveAttribute('stroke', '#0068d6')
  })

  it('names a state diagram as such', async () => {
    const states = {
      ...flow,
      kind: 'state',
      nodes: flow.nodes.map((n) => ({ ...n, shape: n.shape === 'decision' ? 'state' : n.shape })),
    }
    render(<UiPartView part={part(states, 'state_diagram')} />)
    expect(await screen.findByRole('img', { name: 'State diagram: Deploy' })).toBeInTheDocument()
  })

  it('shows the diagram as a list on request', async () => {
    render(<UiPartView part={part(flow)} />)
    await screen.findByRole('img', { name: 'Flowchart: Deploy' })
    const toggle = screen.getByRole('button', { name: 'Show as list' })
    expect(toggle).toHaveAttribute('aria-expanded', 'false')
    fireEvent.click(toggle)
    expect(toggle).toHaveAttribute('aria-expanded', 'true')
    const list = screen.getByTestId('diagram-list')
    expect(within(list).getByText('Tests pass?')).toBeInTheDocument()
    expect(within(list).getByText('yes → Ship it')).toBeInTheDocument()
  })

  it('copies the diagram as Mermaid', async () => {
    const writeText = vi.fn().mockResolvedValue(undefined)
    Object.defineProperty(navigator, 'clipboard', { value: { writeText }, configurable: true })
    render(<UiPartView part={part(flow)} />)
    fireEvent.click(await screen.findByRole('button', { name: 'Copy as Mermaid' }))
    expect(writeText).toHaveBeenCalledWith(diagramMermaid(flow))
    expect(await screen.findByRole('button', { name: 'Copied!' })).toBeInTheDocument()
  })

  it('renders labels as plain text', async () => {
    const nodes = flow.nodes.map((n, i) => (i === 2 ? { ...n, label: '<b>Ship</b>' } : n))
    const { container } = render(<UiPartView part={part({ ...flow, nodes })} />)
    const image = await screen.findByRole('img', { name: 'Flowchart: Deploy' })
    expect(within(image).getByText('<b>Ship</b>')).toBeInTheDocument()
    expect(container.querySelector('b')).toBeNull()
  })

  it.each([
    ['invalid props', part({ ...flow, edges: [{ from: 'build', to: 'nowhere', label: null }] })],
    ['a kind that does not match the component', part(flow, 'state_diagram')],
    ['a newer version', { ...part(flow), version: 2 }],
  ])('renders the fallback text for %s', (_, uiPart) => {
    render(<UiPartView part={{ ...uiPart, fallbackText: '[Old](http://old.example.com/a)' }} />)
    expect(screen.getByTestId('ui-fallback')).toHaveTextContent('Old')
    expect(screen.getByTestId('ui-fallback').querySelector('a')).toBeNull()
    cleanup()
    render(<UiPartView part={uiPart} />)
    expect(screen.getByTestId('ui-fallback')).toHaveTextContent('Fallback outline')
    expect(screen.queryByTestId('diagram-card')).not.toBeInTheDocument()
  })
})

describe('DiagramCard given new props', () => {
  const lights: DiagramProps = {
    kind: 'state',
    title: 'Lights',
    direction: null,
    nodes: [
      { id: 'green', label: 'Green', shape: null, tone: 'good' },
      { id: 'red', label: 'Red', shape: null, tone: 'bad' },
    ],
    edges: [
      { from: 'green', to: 'red', label: 'timer' },
      { from: 'red', to: 'green', label: 'timer' },
    ],
    caption: null,
  }

  function nodeIds(image: HTMLElement) {
    return [...image.querySelectorAll('[data-node]')].map((n) => n.getAttribute('data-node'))
  }

  it('never draws the layout of the previous diagram', async () => {
    const { rerender } = render(<UiPartView part={part(flow)} />)
    await screen.findByRole('img', { name: 'Flowchart: Deploy' })

    rerender(<UiPartView part={part(lights, 'state_diagram')} />)
    expect(screen.queryByRole('img', { name: 'Flowchart: Deploy' })).not.toBeInTheDocument()

    const image = await screen.findByRole('img', { name: 'State diagram: Lights' })
    expect(nodeIds(image)).toEqual(['green', 'red'])
  })

  it('keeps the drawing when the same diagram arrives as a new object', async () => {
    const { rerender } = render(<UiPartView part={part(flow)} />)
    const image = await screen.findByRole('img', { name: 'Flowchart: Deploy' })

    rerender(<UiPartView part={part(structuredClone(flow))} />)
    expect(screen.getByRole('img', { name: 'Flowchart: Deploy' })).toBe(image)
    expect(screen.queryByTestId('diagram-list')).not.toBeInTheDocument()
  })
})
