import { describe, expect, it } from 'vitest'
import { intentOf } from './openuiActions'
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

describe('openUiLibraryEnabled', () => {
  it('is on only for chat', () => {
    expect(openUiLibraryEnabled('chat')).toBe(true)
    expect(openUiLibraryEnabled(undefined)).toBe(false)
    expect(openUiLibraryEnabled('')).toBe(false)
    expect(openUiLibraryEnabled('on')).toBe(false)
  })
})
