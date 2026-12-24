import { describe, expect, it, vi, afterEach, beforeAll } from 'vitest'
import { act, cleanup, fireEvent, render, screen, within } from '@testing-library/react'
import type { UiPart } from '../../types'
import { GenuiActionsContext } from './actionsContext'
import A2uiPartView from './A2uiPartView'

const CATALOG_ID = 'https://corgi-8732c.web.app/a2ui/catalog/v2.json'

function surface(components: unknown[], dataModel?: Record<string, unknown>) {
  return [
    {
      version: '1.0',
      createSurface: {
        surfaceId: 'answer',
        catalogId: CATALOG_ID,
        components,
        ...(dataModel && { dataModel }),
      },
    },
  ]
}

function part(messages: unknown): UiPart {
  return {
    id: 'p1',
    index: 0,
    type: 'ui',
    component: 'a2ui',
    version: 1,
    props: { messages },
    fallbackText: 'Fallback summary',
  }
}

const FORM = surface(
  [
    {
      id: 'root',
      component: 'Column',
      children: ['intro', 'budget', 'name', 'cheap', 'pace', 'go'],
    },
    {
      id: 'intro',
      component: 'Text',
      text: '**A few questions first.** [Kyoto guide](https://example.com/kyoto)',
    },
    {
      id: 'budget',
      component: 'ChoicePicker',
      label: 'Budget',
      options: [
        { label: 'Low', value: 'low' },
        { label: 'Moderate', value: 'moderate' },
        { label: 'High', value: 'high' },
      ],
      value: { '@path': '/form/budget' },
    },
    {
      id: 'name',
      component: 'TextField',
      label: 'Your name',
      value: { '@path': '/form/name' },
      placeholder: 'Optional',
    },
    {
      id: 'cheap',
      component: 'CheckBox',
      label: 'Prefer free sights',
      value: { '@path': '/form/cheap' },
    },
    {
      id: 'pace',
      component: 'Slider',
      label: 'Sights a day',
      min: 1,
      max: 6,
      value: { '@path': '/form/pace' },
    },
    {
      id: 'go',
      component: 'Button',
      child: 'go_child',
      variant: 'primary',
      action: {
        event: {
          name: 'plan_trip',
          userMessage: 'Plan my trip',
          context: {
            budget: { '@path': '/form/budget' },
            name: { '@path': '/form/name' },
            cheap: { '@path': '/form/cheap' },
            pace: { '@path': '/form/pace' },
          },
        },
      },
    },
    { id: 'go_child', component: 'Text', text: 'Plan my trip' },
  ],
  { form: { budget: ['moderate'], name: '', cheap: false, pace: 3 } }
)

const TEMPLATED = surface(
  [
    { id: 'root', component: 'List', children: { path: '/items', componentId: 'item' } },
    {
      id: 'item',
      component: 'Text',
      text: {
        '@call': 'formatString',
        args: { value: '${name} costs ${formatCurrency(value:${cost},currency:"JPY")}' },
      },
    },
  ],
  {
    items: [
      { name: 'Rent', cost: 100 },
      { name: 'Food', cost: 5 },
    ],
  }
)

const LINKS = surface([
  { id: 'root', component: 'Row', children: ['open', 'bad'] },
  {
    id: 'open',
    component: 'Button',
    child: 'open_label',
    action: { functionCall: { '@call': 'openUrl', args: { url: 'https://shop.example.com/a' } } },
  },
  { id: 'open_label', component: 'Text', text: 'Open site' },
  {
    id: 'bad',
    component: 'Button',
    child: 'bad_label',
    action: { functionCall: { '@call': 'openUrl', args: { url: 'http://shop.example.com/b' } } },
  },
  { id: 'bad_label', component: 'Text', text: 'Plain http' },
])

const FACTS = surface([{ id: 'root', component: 'Text', text: 'Just facts' }])

function show(messages: unknown, { interactive = true, enabled = true, answered = false } = {}) {
  const sendAction = vi.fn()
  const isInteractive = vi.fn(() => interactive)
  render(
    <GenuiActionsContext.Provider
      value={{ interactive: isInteractive, sendAction, answered: () => answered }}
    >
      <A2uiPartView part={part(messages)} messageId="m1" enabled={enabled} />
    </GenuiActionsContext.Provider>
  )
  return { sendAction, isInteractive }
}

beforeAll(async () => {
  await import('./a2ui/A2uiSurfaceView')
})

afterEach(() => {
  vi.restoreAllMocks()
})

describe('A2uiPartView', () => {
  it('renders a surface from stored messages', async () => {
    const { isInteractive } = show(FORM)
    expect(await screen.findByText('A few questions first.')).toBeInTheDocument()
    expect(screen.getByRole('radiogroup', { name: 'Budget' })).toBeInTheDocument()
    expect(screen.getByRole('textbox', { name: 'Your name' })).toHaveAttribute(
      'placeholder',
      'Optional'
    )
    expect(screen.getByRole('checkbox', { name: 'Prefer free sights' })).not.toBeChecked()
    expect(screen.getByRole('slider', { name: 'Sights a day' })).toHaveValue('3')
    expect(screen.getByRole('button', { name: 'Plan my trip' })).toBeInTheDocument()
    expect(isInteractive).toHaveBeenCalledWith('m1')
  })

  it('expands template children over the data model', async () => {
    show(TEMPLATED)
    expect(await screen.findByText('Rent costs ¥100.00')).toBeInTheDocument()
    expect(screen.getByText('Food costs ¥5.00')).toBeInTheDocument()
  })

  it('Button action sends the data-model context via sendAction', async () => {
    const { sendAction } = show(FORM)
    await act(async () =>
      fireEvent.click(await screen.findByRole('button', { name: 'Plan my trip' }))
    )
    expect(sendAction).toHaveBeenCalledWith({
      source: 'a2ui',
      name: 'Plan my trip',
      values: { budget: ['moderate'], name: '', cheap: false, pace: 3 },
    })
  })

  it('inputs update their bound paths before the action is sent', async () => {
    const { sendAction } = show(FORM)
    fireEvent.click(await screen.findByRole('radio', { name: 'High' }))
    fireEvent.change(screen.getByRole('textbox', { name: 'Your name' }), {
      target: { value: 'Aki' },
    })
    fireEvent.click(screen.getByRole('checkbox', { name: 'Prefer free sights' }))
    fireEvent.change(screen.getByRole('slider', { name: 'Sights a day' }), {
      target: { value: '5' },
    })
    await act(async () => fireEvent.click(screen.getByRole('button', { name: 'Plan my trip' })))
    expect(sendAction).toHaveBeenCalledWith({
      source: 'a2ui',
      name: 'Plan my trip',
      values: { budget: ['high'], name: 'Aki', cheap: true, pace: 5 },
    })
  })

  it('read-only when not interactive: inputs and answer buttons are disabled, but an https openUrl link still opens', async () => {
    const open = vi.spyOn(window, 'open').mockReturnValue(null)
    const { sendAction } = show(FORM, { interactive: false })
    expect(await screen.findByRole('textbox', { name: 'Your name' })).toBeDisabled()
    expect(screen.getByRole('checkbox', { name: 'Prefer free sights' })).toBeDisabled()
    expect(screen.getByRole('slider', { name: 'Sights a day' })).toBeDisabled()
    expect(screen.getByRole('radio', { name: 'High' })).toBeDisabled()
    expect(screen.getByRole('button', { name: 'Plan my trip' })).toBeDisabled()
    await act(async () => fireEvent.click(screen.getByRole('button', { name: 'Plan my trip' })))
    expect(sendAction).not.toHaveBeenCalled()
    cleanup()
    show(LINKS, { interactive: false })
    const link = await screen.findByRole('button', { name: /Open site/ })
    expect(link).toBeEnabled()
    await act(async () => fireEvent.click(link))
    await act(async () => fireEvent.click(screen.getByRole('button', { name: 'Plain http' })))
    expect(open).toHaveBeenCalledTimes(1)
    expect(open).toHaveBeenCalledWith('https://shop.example.com/a', '_blank', 'noopener,noreferrer')
  })

  it('Text markdown goes through MarkdownMessage (sanitised)', async () => {
    show(
      surface([
        {
          id: 'root',
          component: 'Text',
          text: '**Bold** <script>window.hacked = 1</script> [bad](javascript:alert(1)) [ok](https://example.com/kyoto)',
        },
      ])
    )
    const bold = await screen.findByText('Bold')
    expect(bold.tagName).toBe('STRONG')
    const view = screen.getByTestId('a2ui-surface')
    expect(view.querySelector('script')).toBeNull()
    expect(within(view).getByText('bad').closest('a')).toBeNull()
    expect(within(view).getByText('ok').closest('a')).toHaveAttribute(
      'referrerpolicy',
      'no-referrer'
    )
  })

  it('opens an https openUrl in a new tab with no opener or referrer, and no other scheme', async () => {
    const open = vi.spyOn(window, 'open').mockReturnValue(null)
    show(LINKS)
    await act(async () => fireEvent.click(await screen.findByRole('button', { name: 'Open site' })))
    await act(async () => fireEvent.click(screen.getByRole('button', { name: 'Plain http' })))
    expect(open).toHaveBeenCalledTimes(1)
    expect(open).toHaveBeenCalledWith('https://shop.example.com/a', '_blank', 'noopener,noreferrer')
  })

  it('draws an openUrl button as a bordered link with an outward arrow, even when the model asks for borderless', async () => {
    show(
      surface([
        { id: 'root', component: 'Row', children: ['view', 'more'] },
        {
          id: 'view',
          component: 'Button',
          variant: 'borderless',
          child: 'view_label',
          action: {
            functionCall: { '@call': 'openUrl', args: { url: 'https://shop.example.com/a' } },
          },
        },
        { id: 'view_label', component: 'Text', text: 'View item' },
        {
          id: 'more',
          component: 'Button',
          variant: 'borderless',
          child: 'more_label',
          action: { event: { name: 'more' } },
        },
        { id: 'more_label', component: 'Text', text: 'Show more' },
      ])
    )
    const link = await screen.findByRole('button', { name: /View item/ })
    expect(link.className).toContain('border-blue-200')
    expect(link.className).toContain('text-blue-700')
    expect(link).toHaveTextContent('↗')
    expect(link.querySelector('[aria-hidden="true"]')).toHaveTextContent('↗')
    const more = screen.getByRole('button', { name: 'Show more' })
    expect(more.className).not.toContain('border')
    expect(more).not.toHaveTextContent('↗')
  })

  it('icons need no web font', async () => {
    show(
      surface([
        { id: 'root', component: 'Row', children: ['icon', 'label'] },
        { id: 'icon', component: 'Icon', name: 'home' },
        { id: 'label', component: 'Text', text: 'Home' },
      ])
    )
    expect(await screen.findByText('Home')).toBeInTheDocument()
    expect(screen.getByTestId('a2ui-surface').querySelector('svg')).not.toBeNull()
    expect(document.querySelector('link[href*="fonts.googleapis.com"]')).toBeNull()
    expect(document.querySelector('style')?.textContent ?? '').not.toContain('fonts.googleapis.com')
  })

  it('older interactive surfaces show Answered', async () => {
    show(FORM, { interactive: false, answered: true })
    expect(await screen.findByText('A few questions first.')).toBeInTheDocument()
    expect(screen.getByTestId('genui-answered')).toHaveTextContent('Answered')
  })

  it('does not show Answered on the latest surface', async () => {
    show(FORM)
    expect(await screen.findByText('A few questions first.')).toBeInTheDocument()
    expect(screen.queryByTestId('genui-answered')).toBeNull()
  })

  it('does not show Answered on an older surface with no controls', async () => {
    show(FACTS, { interactive: false, answered: true })
    expect(await screen.findByText('Just facts')).toBeInTheDocument()
    expect(screen.queryByTestId('genui-answered')).toBeNull()
  })

  it('shows the fallback text when the A2UI catalog is off', () => {
    show(FORM, { enabled: false })
    expect(screen.getByTestId('ui-fallback')).toHaveTextContent('Fallback summary')
    expect(screen.queryByText('A few questions first.')).toBeNull()
  })

  it('shows the fallback text when the part has no messages', () => {
    render(<A2uiPartView part={{ ...part([]), props: {} }} messageId="m1" enabled />)
    expect(screen.getByTestId('ui-fallback')).toHaveTextContent('Fallback summary')
  })

  it('shows the fallback text for a part version it does not know', async () => {
    render(<A2uiPartView part={{ ...part(FORM), version: 2 }} messageId="m1" enabled />)
    expect(await screen.findByTestId('ui-fallback')).toHaveTextContent('Fallback summary')
  })

  it('shows the fallback text when the messages cannot be processed', async () => {
    vi.spyOn(console, 'error').mockImplementation(() => {})
    show([
      {
        version: '1.0',
        createSurface: {
          surfaceId: 'answer',
          catalogId: 'https://other.example/catalog.json',
          components: [],
        },
      },
    ])
    expect(await screen.findByTestId('ui-fallback')).toHaveTextContent('Fallback summary')
  })

  it('shows the fallback text when the surface has no root component', async () => {
    show(surface([{ id: 'other', component: 'Text', text: 'Orphan' }]))
    expect(await screen.findByTestId('ui-fallback')).toHaveTextContent('Fallback summary')
  })
})
