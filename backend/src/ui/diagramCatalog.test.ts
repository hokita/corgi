import { describe, it, expect } from 'vitest'
import { z } from 'zod'
import {
  MAX_DIAGRAM_EDGES,
  MAX_DIAGRAM_NODES,
  diagramFallbackText,
  diagramMermaid,
  diagramOutline,
  diagramProps,
  validateDiagram,
} from './shared/catalog'
import type { DiagramProps } from './shared/catalog'
import { portableSchema } from './portableSchema'

const flow: DiagramProps = {
  kind: 'flowchart',
  title: 'When corgi may draw a chart',
  direction: null,
  nodes: [
    { id: 'called', label: 'render_chart is called', shape: 'start', tone: null },
    { id: 'searched', label: 'Search ran this turn?', shape: 'decision', tone: 'warn' },
    { id: 'validate', label: 'Validate props', shape: 'step', tone: null },
    { id: 'refuse', label: 'Refuse', shape: 'end', tone: 'bad' },
  ],
  edges: [
    { from: 'called', to: 'searched', label: null },
    { from: 'searched', to: 'validate', label: 'yes' },
    { from: 'searched', to: 'refuse', label: 'no' },
    { from: 'validate', to: 'validate', label: 'retry once' },
  ],
  caption: 'Charts need data from this turn.',
}

const states: DiagramProps = {
  kind: 'state',
  title: 'Reply stream states',
  direction: 'right',
  nodes: [
    { id: 'start', label: 'Start', shape: 'start', tone: null },
    { id: 'idle', label: 'Idle', shape: 'state', tone: null },
    { id: 'streaming', label: 'Streaming', shape: 'state', tone: null },
    { id: 'complete', label: 'Complete', shape: 'state', tone: 'good' },
    { id: 'end', label: 'End', shape: 'end', tone: null },
  ],
  edges: [
    { from: 'start', to: 'idle', label: null },
    { from: 'idle', to: 'streaming', label: 'send' },
    { from: 'streaming', to: 'streaming', label: 'part.delta' },
    { from: 'streaming', to: 'complete', label: 'message.end' },
    { from: 'streaming', to: 'idle', label: 'Stop' },
    { from: 'complete', to: 'end', label: null },
  ],
  caption: null,
}

function errorsOf(value: unknown): string[] {
  const result = validateDiagram(value)
  return result.ok ? [] : result.errors
}

describe('validateDiagram', () => {
  it('accepts a flowchart and a state diagram with self-loops and cycles', () => {
    expect(validateDiagram({ ...flow, extra: 1 })).toEqual({ ok: true, props: flow })
    expect(validateDiagram(states)).toEqual({ ok: true, props: states })
  })

  it('rejects a duplicate node id', () => {
    const nodes = [...flow.nodes, { ...flow.nodes[2], label: 'Again' }]
    expect(errorsOf({ ...flow, nodes })).toEqual(['nodes.4.id: duplicate id "validate"'])
  })

  it('rejects ids outside lowercase letters, digits and underscores', () => {
    const nodes = flow.nodes.map((n, i) => (i === 0 ? { ...n, id: 'Called!' } : n))
    const edges = flow.edges.map((e, i) => (i === 0 ? { ...e, from: 'Called!' } : e))
    expect(errorsOf({ ...flow, nodes, edges })).toEqual([
      'nodes.0.id: use only lowercase letters, digits and _',
    ])
  })

  it('rejects an edge that names an unknown node', () => {
    const edges = [...flow.edges.slice(0, 2), { from: 'searched', to: 'nowhere', label: 'no' }]
    expect(errorsOf({ ...flow, edges })).toEqual(['edges.2.to: unknown node "nowhere"'])
  })

  it('rejects a decision shape in a state diagram', () => {
    const nodes = states.nodes.map((n) => (n.id === 'idle' ? { ...n, shape: 'decision' } : n))
    expect(errorsOf({ ...states, nodes })).toEqual([
      'nodes.1.shape: a state diagram uses state, start and end shapes only',
    ])
  })

  it('rejects a second start node', () => {
    const nodes = [...states.nodes, { id: 'again', label: 'Again', shape: 'start', tone: null }]
    expect(errorsOf({ ...states, nodes })).toEqual(['nodes.5.shape: only one start node'])
  })

  it('accepts several start nodes in a flowchart, as when two clients each start a flow', () => {
    const nodes = [...flow.nodes, { id: 'mobile', label: 'Mobile app', shape: 'start', tone: null }]
    const edges = [...flow.edges, { from: 'mobile', to: 'searched', label: null }]
    expect(validateDiagram({ ...flow, nodes, edges })).toMatchObject({ ok: true })
  })

  it('rejects a duplicate edge', () => {
    const edges = [...flow.edges, { from: 'searched', to: 'validate', label: 'yes' }]
    expect(errorsOf({ ...flow, edges })).toEqual(['edges.4: duplicate edge'])
  })

  it('limits nodes and edges', () => {
    const nodes = Array.from({ length: MAX_DIAGRAM_NODES + 1 }, (_, i) => ({
      id: `n${i}`,
      label: `Step ${i}`,
      shape: null,
      tone: null,
    }))
    expect(errorsOf({ ...flow, nodes, edges: [{ from: 'n0', to: 'n1', label: null }] })).toEqual([
      `nodes: Too big: expected array to have <=${MAX_DIAGRAM_NODES} items`,
    ])
    const edges = Array.from({ length: MAX_DIAGRAM_EDGES + 1 }, (_, i) => ({
      from: 'called',
      to: 'searched',
      label: `e${i}`,
    }))
    expect(errorsOf({ ...flow, edges })).toEqual([
      `edges: Too big: expected array to have <=${MAX_DIAGRAM_EDGES} items`,
    ])
  })
})

describe('diagram schema', () => {
  it('fits the portable subset', () => {
    expect(() => portableSchema(z.toJSONSchema(diagramProps))).not.toThrow()
  })

  it('normalised diagram props never put an array directly inside an array', () => {
    const result = validateDiagram(states)
    const nested = (value: unknown, inside = false): boolean =>
      Array.isArray(value)
        ? inside || value.some((item) => nested(item, true))
        : typeof value === 'object' && value !== null
          ? Object.values(value).some((item) => nested(item))
          : false
    expect(result.ok && nested(result.props)).toBe(false)
  })
})

describe('diagramFallbackText', () => {
  it('lists each node with its outgoing edges, then the caption', () => {
    expect(diagramFallbackText(flow)).toBe(
      [
        '**When corgi may draw a chart**',
        '',
        '1. render\\_chart is called',
        '   - → Search ran this turn?',
        '2. Search ran this turn?',
        '   - yes → Validate props',
        '   - no → Refuse',
        '3. Validate props',
        '   - retry once → Validate props',
        '4. Refuse',
        '',
        'Charts need data from this turn.',
      ].join('\n')
    )
  })

  it('is the title, the outline and the caption', () => {
    expect(diagramFallbackText(flow)).toBe(
      `**When corgi may draw a chart**\n\n${diagramOutline(flow)}\n\nCharts need data from this turn.`
    )
    expect(diagramOutline(flow).startsWith('1. render\\_chart is called\n')).toBe(true)
  })

  it('escapes markdown in labels', () => {
    const nodes = flow.nodes.map((n, i) => (i === 3 ? { ...n, label: '<b>Refuse</b> *now*' } : n))
    expect(diagramFallbackText({ ...flow, nodes })).toContain('4. \\<b\\>Refuse\\</b\\> \\*now\\*')
  })
})

describe('diagramMermaid', () => {
  it('writes a flowchart with prefixed ids, quoted labels and shapes', () => {
    const quoted = {
      ...flow,
      nodes: flow.nodes.map((n, i) => (i === 2 ? { ...n, label: 'Validate "props"' } : n)),
    }
    expect(diagramMermaid(quoted)).toBe(
      [
        'flowchart TD',
        '  n_called(["render_chart is called"])',
        '  n_searched{"Search ran this turn?"}',
        '  n_validate["Validate #quot;props#quot;"]',
        '  n_refuse(["Refuse"])',
        '  n_called --> n_searched',
        '  n_searched -->|"yes"| n_validate',
        '  n_searched -->|"no"| n_refuse',
        '  n_validate -->|"retry once"| n_validate',
      ].join('\n')
    )
  })

  it('writes a state diagram with [*] for start and end', () => {
    expect(diagramMermaid(states)).toBe(
      [
        'stateDiagram-v2',
        '  direction LR',
        '  state "Idle" as n_idle',
        '  state "Streaming" as n_streaming',
        '  state "Complete" as n_complete',
        '  [*] --> n_idle',
        '  n_idle --> n_streaming : send',
        '  n_streaming --> n_streaming : part.delta',
        '  n_streaming --> n_complete : message.end',
        '  n_streaming --> n_idle : Stop',
        '  n_complete --> [*]',
      ].join('\n')
    )
  })
})
