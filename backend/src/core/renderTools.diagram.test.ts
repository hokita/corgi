import { describe, it, expect } from 'vitest'
import { z } from 'zod'
import { RenderSession, renderToolSpecs } from './renderTools'
import { MAX_UI_PARTS } from './limits'
import { portableSchema } from '../ui/portableSchema'
import { diagramFallbackText, diagramProps } from '../ui/shared/catalog'
import type { DiagramProps } from '../ui/shared/catalog'

const flow: DiagramProps = {
  kind: 'flowchart',
  title: 'Deploy',
  direction: null,
  nodes: [
    { id: 'build', label: 'Build', shape: 'start', tone: null },
    { id: 'ok', label: 'Tests pass?', shape: 'decision', tone: null },
    { id: 'ship', label: 'Ship', shape: 'end', tone: 'good' },
  ],
  edges: [
    { from: 'build', to: 'ok', label: null },
    { from: 'ok', to: 'ship', label: 'yes' },
    { from: 'ok', to: 'build', label: 'no' },
  ],
  caption: null,
}
const states: DiagramProps = {
  ...flow,
  kind: 'state',
  nodes: flow.nodes.map((n) => ({ ...n, shape: n.shape === 'decision' ? 'state' : n.shape })),
}

function call(args: unknown, callId = 'c1') {
  return { callId, name: 'render_diagram', args }
}

describe('render_diagram', () => {
  it('is declared with the portable diagram schema only when diagrams are enabled', () => {
    expect(renderToolSpecs(['table', 'chart']).map((s) => s.name)).not.toContain('render_diagram')
    const spec = renderToolSpecs(['diagram'])[0]
    expect(spec.name).toBe('render_diagram')
    expect(spec.inputSchema).toEqual(portableSchema(z.toJSONSchema(diagramProps)))
    expect(spec.description).toContain("Explain; don't invent facts")
  })

  it('turns a flowchart or a state diagram into a flowchart or state_diagram ui item', () => {
    const session = new RenderSession(['diagram'])
    expect(session.handle(call(flow))).toEqual({
      result: { ok: true },
      item: {
        type: 'ui',
        component: 'flowchart',
        version: 1,
        props: flow,
        fallbackText: diagramFallbackText(flow),
      },
    })
    expect(session.handle(call(states, 'c2')).item?.component).toBe('state_diagram')
  })

  it('needs no fetched data, since a diagram explains rather than reports numbers', () => {
    const session = new RenderSession(['diagram'])
    expect(session.handle(call(flow), { hasData: false }).result).toEqual({ ok: true })
  })

  it('asks for one fix, then withdraws the tool with the give-up instruction', () => {
    const session = new RenderSession(['diagram'])
    const broken = { ...flow, edges: [{ from: 'build', to: 'nowhere', label: null }] }
    expect(session.handle(call(broken)).result).toEqual({
      ok: false,
      errors: ['edges.0.to: unknown node "nowhere"'],
      next: 'Fix these errors and call render_diagram once more.',
    })
    expect(session.handle(call(broken, 'c2')).result).toMatchObject({
      ok: false,
      next: 'Do not call render_diagram again. Describe the steps as a numbered list in your reply instead.',
    })
    expect(session.tools.map((t) => t.name)).not.toContain('render_diagram')
  })

  it(`counts toward the ${MAX_UI_PARTS}-part limit`, () => {
    const session = new RenderSession(['diagram'], 1)
    expect(session.handle(call(flow)).item).toBeDefined()
    const second = session.handle(call(flow, 'c2'))
    expect(second.item).toBeUndefined()
    expect(second.fallbackText).toBe(diagramFallbackText(flow))
  })
})
