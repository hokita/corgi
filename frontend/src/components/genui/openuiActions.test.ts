import { describe, expect, it } from 'vitest'
import { createParser } from '@openuidev/react-lang'
import { intentOf } from './openuiActions'
import { openUiLibrary } from './openui/library'
import { openUiLibraryEnabled } from './openuiFlag'

const submit = {
  type: 'continue_conversation',
  params: {},
  humanFriendlyMessage: 'Plan my trip',
  formName: 'trip',
  formState: {
    trip: {
      name: { value: 'Hide' },
      likes: { value: { food: true, temples: false } },
      budget: { value: [20000] },
      range: { value: [1000, 5000] },
      stay: { value: 'ryokan' },
      agree: { value: true },
      odd: { value: { nested: { deep: 1 } } },
    },
  },
}

describe('intentOf', () => {
  it('turns a form submit into a message with the field values', () => {
    expect(intentOf(submit)).toEqual({
      kind: 'message',
      action: {
        source: 'openui',
        name: 'Plan my trip',
        values: {
          name: 'Hide',
          likes: ['food'],
          budget: 20000,
          range: ['1000', '5000'],
          stay: 'ryokan',
          agree: true,
        },
      },
    })
  })

  it('sends only the text for an action outside a form', () => {
    expect(
      intentOf({ ...submit, formName: undefined, humanFriendlyMessage: 'Tell me more' })
    ).toEqual({ kind: 'message', action: { source: 'openui', name: 'Tell me more', values: {} } })
  })

  it('shortens a message name to 80 characters', () => {
    const intent = intentOf({
      ...submit,
      formName: undefined,
      humanFriendlyMessage: 'a'.repeat(90),
    })
    expect(intent?.kind === 'message' && intent.action.name).toBe(`${'a'.repeat(79)}…`)
  })

  it('ignores a message with no text', () => {
    expect(intentOf({ ...submit, formName: undefined, humanFriendlyMessage: '  ' })).toBeUndefined()
  })

  it('opens only https links', () => {
    const open = (url: string) =>
      intentOf({ type: 'open_url', params: { url }, humanFriendlyMessage: '' })
    expect(open('https://shop.example.com/a')).toEqual({
      kind: 'link',
      url: 'https://shop.example.com/a',
    })
    expect(open('http://shop.example.com/a')).toBeUndefined()
    expect(open('javascript:alert(1)')).toBeUndefined()
  })

  it('ignores other action types', () => {
    expect(intentOf({ type: 'custom', params: {}, humanFriendlyMessage: 'x' })).toBeUndefined()
  })
})

describe('intentOf with the program', () => {
  const program = createParser(openUiLibrary.toJSONSchema()).parse(
    [
      'root = Card([f, other])',
      'f = Form("trip", Buttons([Button("Plan my trip")]), [c1, c2, c3, c4, c5])',
      'c1 = FormControl("Notes", TextArea("notes", "Anything else?"))',
      'c2 = FormControl("Budget", RadioGroup("budget", [RadioItem("Low", "l", "low"), RadioItem("Moderate", "m", "moderate")], "moderate"))',
      'c3 = FormControl("Days", Slider("days", "discrete", 1, 14, 1, [5], "Days"))',
      'c4 = FormControl("Likes", CheckBoxGroup("likes", [CheckBoxItem("Food", "f", "food", true), CheckBoxItem("Temples", "t", "temples")]))',
      'c5 = FormControl("Pace", RadioGroup("pace", [RadioItem("Relaxed", "r", "relaxed")]))',
      'other = Form("other", Buttons([Button("Go")]), [FormControl("Mood", RadioGroup("mood", [RadioItem("Calm", "c", "calm")], "calm"))])',
    ].join('\n')
  ).root

  it('sends the defaults the user left as they were', () => {
    const event = {
      type: 'continue_conversation',
      params: {},
      humanFriendlyMessage: 'Plan my trip',
      formName: 'trip',
      formState: { trip: { notes: { value: 'quiet' } } },
    }
    expect(intentOf(event, program)).toEqual({
      kind: 'message',
      action: {
        source: 'openui',
        name: 'Plan my trip',
        values: { budget: 'moderate', days: 5, likes: ['food'], notes: 'quiet' },
      },
    })
  })

  it('lets what the user chose win over a default', () => {
    const event = {
      type: 'continue_conversation',
      params: {},
      humanFriendlyMessage: 'Plan my trip',
      formName: 'trip',
      formState: {
        trip: { budget: { value: 'low' }, likes: { value: { food: false, temples: true } } },
      },
    }
    const intent = intentOf(event, program)
    expect(intent?.kind === 'message' && intent.action.values).toEqual({
      budget: 'low',
      days: 5,
      likes: ['temples'],
    })
  })
})

describe('openUiLibraryEnabled', () => {
  it('is on only for chat', () => {
    expect(openUiLibraryEnabled('chat')).toBe(true)
    expect(openUiLibraryEnabled(undefined)).toBe(false)
    expect(openUiLibraryEnabled('')).toBe(false)
    expect(openUiLibraryEnabled('on')).toBe(false)
  })
})
