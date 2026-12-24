import { describe, expect, it, vi } from 'vitest'
import { fireEvent, render, screen } from '@testing-library/react'
import catalog from '../../../../ui/a2ui-agent-catalog.json'
import A2uiSurfaceView from '../A2uiSurfaceView'
import { MAX_A2UI_EXPANDED_NODES } from '../limits'

type Component = Record<string, unknown>

function show(components: Component[], dataModel: Record<string, unknown>) {
  render(
    <A2uiSurfaceView
      messages={[
        {
          version: '1.0',
          createSurface: {
            surfaceId: 'answer',
            catalogId: catalog.catalogId,
            components,
            dataModel,
          },
        },
      ]}
      version={1}
      interactive
      answered={false}
      onAction={vi.fn()}
      fallback={<p data-testid="ui-fallback">Fallback</p>}
    />
  )
  return screen.getByTestId('a2ui-surface')
}

const text = (id: string, value: unknown): Component => ({ id, component: 'Text', text: value })

describe('A2UI expansion budget', () => {
  it('renders nested template lists up to the surface budget, then one notice, quickly', () => {
    const levels = 7
    const components: Component[] = [
      { id: 'root', component: 'List', children: { path: '/items', componentId: 'l0' } },
      ...Array.from({ length: levels - 1 }, (_, i) => ({
        id: `l${i}`,
        component: 'List',
        children: { path: '/items', componentId: `l${i + 1}` },
      })),
      text(`l${levels - 1}`, 'leaf'),
    ]
    const started = performance.now()
    const surface = show(components, { items: Array.from({ length: 10 }, (_, i) => i) })
    expect(performance.now() - started).toBeLessThan(3000)
    const nodes = surface.querySelectorAll('[data-a2ui]').length
    expect(nodes).toBeGreaterThan(MAX_A2UI_EXPANDED_NODES - levels)
    expect(nodes).toBeLessThanOrEqual(MAX_A2UI_EXPANDED_NODES)
    expect(screen.getAllByTestId('a2ui-too-large')).toHaveLength(1)
    expect(screen.getByTestId('a2ui-too-large')).toHaveTextContent('Too large to show the rest.')
  })

  it('shares one budget across sibling lists', () => {
    const components: Component[] = [
      { id: 'root', component: 'Column', children: ['a', 'b'] },
      { id: 'a', component: 'List', children: { path: '/items', componentId: 'leaf' } },
      { id: 'b', component: 'List', children: { path: '/items', componentId: 'leaf' } },
      text('leaf', 'leaf'),
    ]
    const surface = show(components, { items: Array.from({ length: 400 }, (_, i) => i) })
    expect(surface.querySelectorAll('[data-a2ui]').length).toBe(MAX_A2UI_EXPANDED_NODES)
    expect(screen.getAllByTestId('a2ui-too-large')).toHaveLength(1)
  })

  it('renders a templated museum list in full', () => {
    const museums = Array.from({ length: 12 }, (_, i) => ({ name: `Museum ${i}`, area: 'Ueno' }))
    show(
      [
        { id: 'root', component: 'Column', children: ['title', 'list'] },
        text('title', 'Museums'),
        { id: 'list', component: 'List', children: { path: '/museums', componentId: 'card' } },
        { id: 'card', component: 'Card', child: 'body' },
        { id: 'body', component: 'Column', children: ['name', 'area'] },
        text('name', { '@path': 'name' }),
        text('area', { '@path': 'area' }),
      ],
      { museums }
    )
    for (const museum of museums) expect(screen.getByText(museum.name)).toBeInTheDocument()
    expect(screen.getAllByRole('listitem')).toHaveLength(museums.length)
    expect(screen.queryByTestId('a2ui-too-large')).toBeNull()
  })

  it('renders every tab panel, so the budget counts what is in the page, and hides the inactive ones', () => {
    show(
      [
        {
          id: 'root',
          component: 'Tabs',
          tabs: [
            { title: 'Day 1', child: 'one' },
            { title: 'Day 2', child: 'two' },
          ],
        },
        text('one', 'Temples'),
        text('two', 'Markets'),
      ],
      {}
    )
    expect(screen.getByText('Temples')).toBeVisible()
    expect(screen.getByText('Markets')).not.toBeVisible()
    fireEvent.click(screen.getByRole('tab', { name: 'Day 2' }))
    expect(screen.getByText('Markets')).toBeVisible()
    expect(screen.getByText('Temples')).not.toBeVisible()
  })
})
