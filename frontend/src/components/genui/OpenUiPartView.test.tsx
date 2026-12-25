import { describe, expect, it, vi, afterEach, beforeAll } from 'vitest'
import { act, fireEvent, render, screen } from '@testing-library/react'
import type { UiPart } from '../../types'
import { GenuiActionsContext } from './actionsContext'
import OpenUiPartView from './OpenUiPartView'

function part(source: string): UiPart {
  return {
    id: 'p1',
    index: 0,
    type: 'ui',
    component: 'openui',
    version: 1,
    props: { source },
    fallbackText: 'Fallback summary',
  }
}

const PROGRAM = [
  'root = Card([h, f, more, links])',
  'h = CardHeader("Trip planner")',
  'f = Form("trip", Buttons([Button("Plan my trip")]), [FormControl("Notes", TextArea("notes", "Anything else?"))])',
  'more = FollowUpBlock([FollowUpItem("Tell me more")])',
  'links = Buttons([Button("Open site", @OpenUrl("https://shop.example.com/a"))])',
].join('\n')

function show(interactive: boolean, enabled = true, answered = false, source = PROGRAM) {
  const sendAction = vi.fn()
  const isInteractive = vi.fn(() => interactive)
  render(
    <GenuiActionsContext.Provider
      value={{ interactive: isInteractive, sendAction, answered: () => answered }}
    >
      <OpenUiPartView part={part(source)} messageId="m1" enabled={enabled} />
    </GenuiActionsContext.Provider>
  )
  return { sendAction, isInteractive }
}

beforeAll(async () => {
  await import('./openui/OpenUiProgram')
})

afterEach(() => {
  vi.restoreAllMocks()
})

describe('OpenUiPartView', () => {
  it('renders a Card program from a part', async () => {
    const { isInteractive } = show(true)
    expect(await screen.findByText('Trip planner')).toBeInTheDocument()
    expect(isInteractive).toHaveBeenCalledWith('m1')
  })

  it("shows nothing for an older answer's FollowUpBlock: corgi's suggestion chips are the one follow-up UI", async () => {
    show(true)
    expect(await screen.findByText('Trip planner')).toBeInTheDocument()
    expect(screen.getByText('Open site')).toBeInTheDocument()
    expect(screen.queryByText('Tell me more')).toBeNull()
  })

  it('Form submit sends field values', async () => {
    const { sendAction } = show(true)
    const notes = await screen.findByPlaceholderText('Anything else?')
    fireEvent.change(notes, { target: { value: 'quiet places' } })
    await act(async () => fireEvent.click(screen.getByText('Plan my trip')))
    expect(sendAction).toHaveBeenCalledWith({
      source: 'openui',
      name: 'Plan my trip',
      values: { notes: 'quiet places' },
    })
  })

  it('Form submit sends the preselected answers the user accepted', async () => {
    const sendAction = vi.fn()
    const source = [
      'root = Card([f])',
      'f = Form("trip", Buttons([Button("Plan my trip")]), [FormControl("Budget", RadioGroup("budget", [RadioItem("Low", "low"), RadioItem("Moderate", "moderate")], "moderate"))])',
    ].join('\n')
    render(
      <GenuiActionsContext.Provider
        value={{ interactive: () => true, sendAction, answered: () => false }}
      >
        <OpenUiPartView part={part(source)} messageId="m1" enabled />
      </GenuiActionsContext.Provider>
    )
    await act(async () => fireEvent.click(await screen.findByText('Plan my trip')))
    expect(sendAction).toHaveBeenCalledWith({
      source: 'openui',
      name: 'Plan my trip',
      values: { budget: 'moderate' },
    })
  })

  it('opens an https link in a new tab with no opener or referrer', async () => {
    const open = vi.spyOn(window, 'open').mockReturnValue(null)
    show(true)
    await act(async () => fireEvent.click(await screen.findByText('Open site')))
    expect(open).toHaveBeenCalledWith('https://shop.example.com/a', '_blank', 'noopener,noreferrer')
  })

  it('not interactive when isInteractive is false', async () => {
    const open = vi.spyOn(window, 'open').mockReturnValue(null)
    const { sendAction } = show(false)
    await act(async () => fireEvent.click(await screen.findByText('Plan my trip')))
    await act(async () => fireEvent.click(screen.getByText('Open site')))
    expect(sendAction).not.toHaveBeenCalled()
    expect(open).not.toHaveBeenCalled()
  })

  it('older interactive cards show Answered', async () => {
    show(false, true, true)
    expect(await screen.findByText('Trip planner')).toBeInTheDocument()
    expect(screen.getByTestId('genui-answered')).toHaveTextContent('Answered')
  })

  it('does not show Answered on the latest card', async () => {
    show(true)
    expect(await screen.findByText('Trip planner')).toBeInTheDocument()
    expect(screen.queryByTestId('genui-answered')).toBeNull()
  })

  it('does not show Answered on an older card whose only control was a FollowUpBlock', async () => {
    show(
      false,
      true,
      true,
      [
        'root = Card([CardHeader("Just facts"), more])',
        'more = FollowUpBlock([FollowUpItem("Tell me more")])',
      ].join('\n')
    )
    expect(await screen.findByText('Just facts')).toBeInTheDocument()
    expect(screen.queryByTestId('genui-answered')).toBeNull()
  })

  it('does not show Answered on an older card with no controls', async () => {
    show(false, true, true, 'root = Card([CardHeader("Just facts"), TextContent("Plain text")])')
    expect(await screen.findByText('Just facts')).toBeInTheDocument()
    expect(screen.queryByTestId('genui-answered')).toBeNull()
  })

  it('shows the fallback text when the OpenUI library is off', () => {
    show(true, false)
    expect(screen.getByTestId('ui-fallback')).toHaveTextContent('Fallback summary')
    expect(screen.queryByText('Trip planner')).toBeNull()
  })

  it('shows the fallback text for a part version it does not know', async () => {
    render(<OpenUiPartView part={{ ...part(PROGRAM), version: 2 }} messageId="m1" enabled />)
    expect(await screen.findByTestId('ui-fallback')).toHaveTextContent('Fallback summary')
    expect(screen.queryByText('Trip planner')).toBeNull()
  })

  it('shows the fallback text when the part has no source', () => {
    render(<OpenUiPartView part={{ ...part(''), props: {} }} messageId="m1" enabled />)
    expect(screen.getByTestId('ui-fallback')).toHaveTextContent('Fallback summary')
  })
})
