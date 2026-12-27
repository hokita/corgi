import { describe, it, expect } from 'vitest'
import { z } from 'zod'
import {
  MAX_SEQUENCE_MESSAGES,
  MAX_SEQUENCE_PARTICIPANTS,
  sequenceFallbackText,
  sequenceMermaid,
  sequenceOutline,
  sequenceProps,
  validateSequence,
} from './shared/catalog'
import type { SequenceProps } from './shared/catalog'
import { portableSchema } from './portableSchema'

const stream: SequenceProps = {
  title: 'How a reply is streamed',
  participants: [
    { id: 'browser', label: 'Browser' },
    { id: 'backend', label: 'Backend' },
    { id: 'gemini', label: 'Gemini' },
  ],
  messages: [
    { from: 'browser', to: 'backend', label: 'POST message', style: 'call' },
    { from: 'backend', to: 'gemini', label: 'streamStep', style: null },
    { from: 'gemini', to: 'backend', label: 'text / tool calls', style: 'reply' },
    { from: 'backend', to: 'backend', label: 'validate render call', style: 'call' },
    { from: 'backend', to: 'browser', label: 'part.delta (SSE)', style: 'reply' },
    { from: 'browser', to: 'backend', label: 'Stop ends the stream', style: 'note' },
  ],
  caption: 'The backend writes the whole message once, at the end.',
}

function errorsOf(value: unknown): string[] {
  const result = validateSequence(value)
  return result.ok ? [] : result.errors
}

describe('validateSequence', () => {
  it('accepts calls, replies, self messages and notes', () => {
    expect(validateSequence({ ...stream, extra: 1 })).toEqual({ ok: true, props: stream })
  })

  it('rejects a duplicate participant id and a bad id', () => {
    const participants = [...stream.participants, { id: 'gemini', label: 'Again' }]
    expect(errorsOf({ ...stream, participants })).toEqual([
      'participants.3.id: duplicate id "gemini"',
    ])
    const bad = stream.participants.map((p, i) => (i === 0 ? { ...p, id: 'Web App' } : p))
    const messages = stream.messages.filter((m) => m.from !== 'browser' && m.to !== 'browser')
    expect(errorsOf({ ...stream, participants: bad, messages })).toEqual([
      'participants.0.id: use only lowercase letters, digits and _',
    ])
  })

  it('rejects a message to or from an unknown participant', () => {
    const messages = [{ from: 'browser', to: 'firestore', label: 'save', style: null }]
    expect(errorsOf({ ...stream, messages })).toEqual([
      'messages.0.to: unknown participant "firestore"',
    ])
  })

  it('limits participants and messages', () => {
    const participants = Array.from({ length: MAX_SEQUENCE_PARTICIPANTS + 1 }, (_, i) => ({
      id: `p${i}`,
      label: `P${i}`,
    }))
    const one = [{ from: 'p0', to: 'p1', label: 'hi', style: null }]
    expect(errorsOf({ ...stream, participants, messages: one })).toEqual([
      `participants: Too big: expected array to have <=${MAX_SEQUENCE_PARTICIPANTS} items`,
    ])
    const messages = Array.from({ length: MAX_SEQUENCE_MESSAGES + 1 }, () => stream.messages[0])
    expect(errorsOf({ ...stream, messages })).toEqual([
      `messages: Too big: expected array to have <=${MAX_SEQUENCE_MESSAGES} items`,
    ])
  })
})

describe('sequence schema', () => {
  it('fits the portable subset', () => {
    expect(() => portableSchema(z.toJSONSchema(sequenceProps))).not.toThrow()
  })

  it('normalised sequence props never put an array directly inside an array', () => {
    const result = validateSequence(stream)
    const nested = (value: unknown, inside = false): boolean =>
      Array.isArray(value)
        ? inside || value.some((item) => nested(item, true))
        : typeof value === 'object' && value !== null
          ? Object.values(value).some((item) => nested(item))
          : false
    expect(result.ok && nested(result.props)).toBe(false)
  })
})

describe('sequenceOutline and sequenceFallbackText', () => {
  it('lists the messages in order, marking replies and notes', () => {
    expect(sequenceOutline(stream)).toBe(
      [
        '1. Browser → Backend: POST message',
        '2. Backend → Gemini: streamStep',
        '3. Gemini → Backend (reply): text / tool calls',
        '4. Backend → Backend: validate render call',
        '5. Backend → Browser (reply): part.delta (SSE)',
        '6. Note on Browser, Backend: Stop ends the stream',
      ].join('\n')
    )
  })

  it('is the title, the outline and the caption, escaped as plain text', () => {
    expect(sequenceFallbackText(stream)).toBe(
      `**How a reply is streamed**\n\n${sequenceOutline(stream)}\n\nThe backend writes the whole message once, at the end.`
    )
    const tricky = { ...stream, messages: [{ ...stream.messages[0], label: '<b>POST</b> *now*' }] }
    expect(sequenceOutline(tricky)).toBe('1. Browser → Backend: \\<b\\>POST\\</b\\> \\*now\\*')
  })
})

describe('sequenceMermaid', () => {
  it('writes participants with prefixed ids, arrows by style and notes', () => {
    const semicolon = {
      ...stream,
      participants: stream.participants.map((p, i) =>
        i === 2 ? { ...p, label: 'Gemini; API' } : p
      ),
    }
    expect(sequenceMermaid(semicolon)).toBe(
      [
        'sequenceDiagram',
        '  participant p_browser as Browser',
        '  participant p_backend as Backend',
        '  participant p_gemini as Gemini#59; API',
        '  p_browser->>p_backend: POST message',
        '  p_backend->>p_gemini: streamStep',
        '  p_gemini-->>p_backend: text / tool calls',
        '  p_backend->>p_backend: validate render call',
        '  p_backend-->>p_browser: part.delta (SSE)',
        '  Note over p_browser,p_backend: Stop ends the stream',
      ].join('\n')
    )
  })
})
