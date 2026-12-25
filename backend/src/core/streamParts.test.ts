import { describe, expect, it } from 'vitest'
import type { StreamItem } from '../providers/AIProvider'
import { PartAssembler } from './parts'
import { inlineText, partEvents } from './streamParts'

const fallback: StreamItem = {
  type: 'notice',
  kind: 'ui_fallback',
  text: "Couldn't show this as UI, so here is a text version.",
  source: 'root = Card([[[ hidden',
  fallbackText: 'Ramen near Shibuya',
}

const NOTICE_THEN_VERSION =
  "\n\n*Couldn't show this as UI, so here is a text version.*\n\nRamen near Shibuya\n\n"

describe('inlineText', () => {
  it('writes a notice as its text followed by its text version, never its hidden source', () => {
    expect(inlineText(fallback)).toBe(NOTICE_THEN_VERSION)
  })

  it('writes a notice without a text version as its text alone', () => {
    expect(inlineText({ type: 'notice', kind: 'truncated', text: 'Cut off.' })).toBe(
      '\n\n*Cut off.*'
    )
  })
})

describe('partEvents with activity parts off', () => {
  it('puts the notice and its text version in the text part, never the hidden source', () => {
    const parts = new PartAssembler()
    const features = { activity: false, reasoning: false, sources: false, ui: true }
    partEvents(parts, 'Here.', features, [])
    partEvents(parts, fallback, features, [])
    expect(parts.parts).toEqual([
      { id: 'p0', index: 0, type: 'text', text: 'Here.' + NOTICE_THEN_VERSION },
    ])
    expect(JSON.stringify(parts.parts)).not.toContain('hidden')
  })
})
