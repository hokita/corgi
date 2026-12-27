import { describe, it, expect } from 'vitest'
import { z } from 'zod'
import { RenderSession, renderToolSpecs } from './renderTools'
import { portableSchema } from '../ui/portableSchema'
import { sequenceFallbackText, sequenceProps } from '../ui/shared/catalog'
import type { SequenceProps } from '../ui/shared/catalog'

const login: SequenceProps = {
  title: 'Sign-in',
  participants: [
    { id: 'app', label: 'App' },
    { id: 'idp', label: 'Google' },
  ],
  messages: [
    { from: 'app', to: 'idp', label: 'redirect', style: 'call' },
    { from: 'idp', to: 'app', label: 'ID token', style: 'reply' },
  ],
  caption: null,
}

function call(args: unknown, callId = 'c1') {
  return { callId, name: 'render_sequence', args }
}

describe('render_sequence', () => {
  it('is declared with the portable sequence schema only when sequences are enabled', () => {
    expect(renderToolSpecs(['diagram']).map((s) => s.name)).not.toContain('render_sequence')
    const spec = renderToolSpecs(['sequence'])[0]
    expect(spec.name).toBe('render_sequence')
    expect(spec.inputSchema).toEqual(portableSchema(z.toJSONSchema(sequenceProps)))
    expect(spec.description).toContain("Explain; don't invent facts")
  })

  it('turns a valid call into a sequence_diagram ui item without fetched data', () => {
    const session = new RenderSession(['sequence'])
    expect(session.handle(call(login), { hasData: false })).toEqual({
      result: { ok: true },
      item: {
        type: 'ui',
        component: 'sequence_diagram',
        version: 1,
        props: login,
        fallbackText: sequenceFallbackText(login),
      },
    })
  })

  it('asks for one fix, then withdraws the tool with the give-up instruction', () => {
    const session = new RenderSession(['sequence'])
    const broken = { ...login, messages: [{ from: 'app', to: 'db', label: 'x', style: null }] }
    expect(session.handle(call(broken)).result).toEqual({
      ok: false,
      errors: ['messages.0.to: unknown participant "db"'],
      next: 'Fix these errors and call render_sequence once more.',
    })
    expect(session.handle(call(broken, 'c2')).result).toMatchObject({
      ok: false,
      next: 'Do not call render_sequence again. List the messages as a numbered list in your reply instead.',
    })
    expect(session.tools.map((t) => t.name)).not.toContain('render_sequence')
  })
})
