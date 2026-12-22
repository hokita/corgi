import { describe, expect, it } from 'vitest'
import { OUTPUT_MODE_LABEL, availableOutputModes, resolveOutputMode } from './outputMode'

describe('availableOutputModes', () => {
  it('is tools only without the flag', () => {
    expect(availableOutputModes(undefined)).toEqual(['tools'])
    expect(availableOutputModes('')).toEqual(['tools'])
  })

  it('puts tools first and keeps known modes in order', () => {
    expect(availableOutputModes('a2ui, openui,bogus')).toEqual(['tools', 'openui', 'a2ui'])
  })
})

describe('resolveOutputMode', () => {
  it('keeps an available mode', () => {
    expect(resolveOutputMode('a2ui', ['tools', 'a2ui'])).toBe('a2ui')
  })

  it('falls back to tools for a missing or unavailable mode', () => {
    expect(resolveOutputMode(undefined, ['tools', 'a2ui'])).toBe('tools')
    expect(resolveOutputMode('openui', ['tools', 'a2ui'])).toBe('tools')
  })
})

describe('OUTPUT_MODE_LABEL', () => {
  it('names each mode', () => {
    expect(OUTPUT_MODE_LABEL).toEqual({ tools: 'Tools', openui: 'OpenUI Lang', a2ui: 'A2UI' })
  })
})
