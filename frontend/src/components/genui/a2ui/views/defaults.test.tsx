import { describe, expect, it, vi } from 'vitest'
import { fireEvent, render, screen } from '@testing-library/react'
import catalog from '../../../../ui/a2ui-agent-catalog.json'
import A2uiSurfaceView from '../A2uiSurfaceView'

type Component = Record<string, unknown>

function show(components: Component[], dataModel?: Record<string, unknown>) {
  render(
    <A2uiSurfaceView
      messages={[
        {
          version: '1.0',
          createSurface: {
            surfaceId: 'answer',
            catalogId: catalog.catalogId,
            components,
            ...(dataModel && { dataModel }),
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

const root = (component: Component, ...rest: Component[]): Component[] => [
  { id: 'root', ...component },
  ...rest,
]
const text = (id: string, value: unknown): Component => ({ id, component: 'Text', text: value })

describe('A2UI Slider steps', () => {
  const slider = (extra: Component) =>
    root(
      { component: 'Column', children: ['s', 'shown'] },
      {
        id: 's',
        component: 'Slider',
        label: 'Share',
        min: 0,
        max: 1,
        value: { '@path': '/v' },
        ...extra,
      },
      text('shown', { '@path': '/v' })
    )

  it('is continuous without steps: min 0 / max 1 accepts 0.37 and the bound value matches', () => {
    show(slider({}), { v: 0 })
    const input = screen.getByRole('slider', { name: 'Share' })
    expect(input).toHaveAttribute('step', 'any')
    fireEvent.change(input, { target: { value: '0.37' } })
    expect(input).toHaveValue('0.37')
    expect(screen.getByText('0.37', { selector: '[data-a2ui="Text"] p' })).toBeInTheDocument()
  })

  it('snaps to (max - min) / steps with steps', () => {
    show(slider({ steps: 4 }), { v: 0 })
    const input = screen.getByRole('slider', { name: 'Share' })
    expect(input).toHaveAttribute('step', '0.25')
    fireEvent.change(input, { target: { value: '0.37' } })
    expect(input).toHaveValue('0.25')
  })
})

describe('A2UI optional props fall back to the catalog defaults', () => {
  const cases: [string, Component[], (surface: HTMLElement) => void][] = [
    [
      'Row justify start, align stretch',
      root({ component: 'Row', children: ['a'] }, text('a', 'A')),
      (s) => {
        const row = s.querySelector('[data-a2ui="Row"]')
        expect(row).toHaveClass('justify-start', 'items-stretch')
      },
    ],
    [
      'Column justify start, align stretch',
      root({ component: 'Column', children: ['a'] }, text('a', 'A')),
      (s) => {
        expect(s.querySelector('[data-a2ui="Column"]')).toHaveClass(
          'justify-start',
          'items-stretch'
        )
      },
    ],
    [
      'List vertical, align stretch',
      root({ component: 'List', children: ['a'] }, text('a', 'A')),
      (s) => {
        expect(s.querySelector('[data-a2ui="List"]')).toHaveClass('flex-col', 'items-stretch')
      },
    ],
    [
      'Divider horizontal',
      root({ component: 'Column', children: ['d'] }, { id: 'd', component: 'Divider' }),
      (s) => {
        expect(s.querySelector('hr[data-a2ui="Divider"]')).not.toBeNull()
      },
    ],
    [
      'Text body',
      root({ component: 'Text', text: 'Body' }),
      (s) => {
        expect(s.querySelector('[data-a2ui="Text"]')).toHaveClass('text-sm')
      },
    ],
    [
      'Button default',
      root({ component: 'Button', child: 'l', action: { event: { name: 'go' } } }, text('l', 'Go')),
      (s) => {
        expect(s.querySelector('[data-a2ui="Button"]')).toHaveClass('border-gray-300')
      },
    ],
    [
      'TextField shortText, no placeholder',
      root({ component: 'TextField', label: 'Name', value: '' }),
      () => {
        const input = screen.getByRole('textbox', { name: 'Name' })
        expect(input).toHaveAttribute('type', 'text')
        expect(input).not.toHaveAttribute('placeholder')
      },
    ],
    [
      'ChoicePicker mutuallyExclusive, checkbox style, not filterable',
      root({
        component: 'ChoicePicker',
        label: 'Pick',
        options: [{ label: 'One', value: 'one' }],
        value: [],
      }),
      () => {
        expect(screen.getByRole('radio', { name: 'One' })).not.toHaveClass('sr-only')
        expect(screen.queryByRole('searchbox')).toBeNull()
      },
    ],
    [
      'Slider min 0',
      root({ component: 'Slider', label: 'Level', max: 10, value: 4 }),
      () => {
        expect(screen.getByRole('slider', { name: 'Level' })).toHaveAttribute('min', '0')
      },
    ],
    [
      'DateTimeInput with no flags picks a date',
      root({ component: 'DateTimeInput', label: 'When', value: '2026-12-24' }),
      (s) => {
        expect(s.querySelector('input')).toHaveAttribute('type', 'date')
      },
    ],
    [
      'DateTimeInput with only enableTime picks a time',
      root({ component: 'DateTimeInput', label: 'When', value: '10:30', enableTime: true }),
      (s) => {
        expect(s.querySelector('input')).toHaveAttribute('type', 'time')
      },
    ],
    [
      'DateTimeInput with both flags picks a date and time',
      root({
        component: 'DateTimeInput',
        label: 'When',
        value: '2026-12-24T10:30',
        enableDate: true,
        enableTime: true,
      }),
      (s) => {
        expect(s.querySelector('input')).toHaveAttribute('type', 'datetime-local')
      },
    ],
    [
      'DateTimeInput with both flags false shows no input',
      root({
        component: 'DateTimeInput',
        label: 'When',
        value: '',
        enableDate: false,
        enableTime: false,
      }),
      (s) => {
        expect(s.querySelector('input')).toBeNull()
      },
    ],
  ]

  it.each(cases)('%s', (_name, components, check) => {
    check(show(components))
  })
})
