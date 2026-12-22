import { describe, expect, it } from 'vitest'
import { OUTPUT_MODES, enabledOutputModes, resolveOutputMode } from './outputMode'

describe('enabledOutputModes', () => {
  it('is tools only when unset', () => {
    expect(enabledOutputModes(undefined)).toEqual(['tools'])
  })

  it('is tools only when empty', () => {
    expect(enabledOutputModes('')).toEqual(['tools'])
  })

  it('keeps catalog order and ignores unknown and duplicate entries', () => {
    expect(enabledOutputModes(' a2ui,openui,bogus,openui')).toEqual(['tools', 'openui', 'a2ui'])
  })

  it('ignores tools in the list', () => {
    expect(enabledOutputModes('tools,openui')).toEqual(['tools', 'openui'])
  })
})

describe('resolveOutputMode', () => {
  it('returns an enabled mode', () => {
    expect(resolveOutputMode('openui', ['tools', 'openui'])).toBe('openui')
  })

  it('falls back to tools for a disabled mode', () => {
    expect(resolveOutputMode('a2ui', ['tools', 'openui'])).toBe('tools')
  })

  it('falls back to tools for a non-string', () => {
    expect(resolveOutputMode(42, ['tools', 'openui', 'a2ui'])).toBe('tools')
  })

  it('falls back to tools when missing', () => {
    expect(resolveOutputMode(undefined, ['tools'])).toBe('tools')
  })

  it('falls back to tools for an unknown string', () => {
    expect(resolveOutputMode('html', [...OUTPUT_MODES])).toBe('tools')
  })
})
