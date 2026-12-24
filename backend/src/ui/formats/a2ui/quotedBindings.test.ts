import { describe, expect, it } from 'vitest'
import { CORGI_A2UI_AGENT_CATALOG_ID } from '../a2uiAgentCatalog'
import { bindQuotedNames } from './quotedBindings'

type Component = Record<string, unknown>

function surface(components: Component[], dataModel: Record<string, unknown>) {
  return [
    {
      version: '1.0',
      createSurface: {
        surfaceId: 'answer',
        catalogId: CORGI_A2UI_AGENT_CATALOG_ID,
        components,
        dataModel,
      },
    },
  ]
}

function componentsOf(messages: unknown[]): Component[] {
  return (messages[0] as { createSurface: { components: Component[] } }).createSurface.components
}

const list = (row: Component, extra: Component[] = []): Component[] => [
  { id: 'root', component: 'List', children: { path: '/rows', componentId: 'row' } },
  row,
  ...extra,
]

const ROWS = {
  rows: [
    { title: 'A', summary: 'Sum A' },
    { title: 'B', summary: 'Sum B' },
  ],
}

describe('bindQuotedNames', () => {
  it('turns a template Text whose whole value is a quoted $name into the binding when the item has that name', () => {
    const result = bindQuotedNames(
      surface(list({ id: 'row', component: 'Text', text: '$summary' }), ROWS)
    )
    expect(result.ok).toBe(true)
    if (!result.ok) return
    expect(componentsOf(result.messages)[1]).toEqual({
      id: 'row',
      component: 'Text',
      text: { '@path': 'summary' },
    })
  })

  it('reaches Texts nested under the template root', () => {
    const result = bindQuotedNames(
      surface(
        list({ id: 'row', component: 'Column', children: ['t', 's'] }, [
          { id: 't', component: 'Card', child: 'tt' },
          { id: 'tt', component: 'Text', text: '$title' },
          { id: 's', component: 'Text', text: '$summary' },
        ]),
        ROWS
      )
    )
    expect(result.ok).toBe(true)
    if (!result.ok) return
    const texts = componentsOf(result.messages).filter((c) => c.component === 'Text')
    expect(texts.map((c) => c.text)).toEqual([{ '@path': 'title' }, { '@path': 'summary' }])
  })

  it('rejects a template Text quoting a $name the items do not have', () => {
    const result = bindQuotedNames(
      surface(list({ id: 'row', component: 'Text', text: '$author' }), ROWS)
    )
    expect(result).toEqual({
      ok: false,
      code: 'invalid',
      errors: [
        'Text "row" shows the literal "$author": the template items have no "author" field.',
      ],
    })
  })

  it('leaves Texts outside templates, other strings and real bindings alone', () => {
    const components: Component[] = [
      { id: 'root', component: 'Column', children: ['top', 'items'] },
      { id: 'top', component: 'Text', text: '$summary' },
      { id: 'items', component: 'List', children: { path: '/rows', componentId: 'row' } },
      { id: 'row', component: 'Column', children: ['price', 'bound', 'mixed'] },
      { id: 'price', component: 'Text', text: '$5 deal' },
      { id: 'bound', component: 'Text', text: { '@path': 'title' } },
      { id: 'mixed', component: 'Text', text: 'see $summary' },
    ]
    const messages = surface(components, ROWS)
    expect(bindQuotedNames(messages)).toEqual({ ok: true, messages })
  })

  it('leaves a Text used both outside and inside a template alone, and rejects the block', () => {
    const messages = surface(
      [
        { id: 'root', component: 'Column', children: ['label', 'items'] },
        { id: 'items', component: 'List', children: { path: '/rows', componentId: 'label' } },
        { id: 'label', component: 'Text', text: '$summary' },
      ],
      ROWS
    )
    const before = JSON.stringify(messages)
    expect(bindQuotedNames(messages)).toEqual({
      ok: false,
      code: 'invalid',
      errors: [
        'Text "label" shows the literal "$summary": it is also used outside a template, where it cannot be bound.',
      ],
    })
    expect(JSON.stringify(messages)).toBe(before)
  })

  it('rejects a Text shared by two templates when one of them lacks the field', () => {
    const result = bindQuotedNames(
      surface(
        [
          { id: 'root', component: 'Column', children: ['a', 'b'] },
          { id: 'a', component: 'List', children: { path: '/rows', componentId: 'label' } },
          { id: 'b', component: 'List', children: { path: '/others', componentId: 'label' } },
          { id: 'label', component: 'Text', text: '$summary' },
        ],
        { ...ROWS, others: [{ title: 'C' }] }
      )
    )
    expect(result).toEqual({
      ok: false,
      code: 'invalid',
      errors: [
        'Text "label" shows the literal "$summary": the template items have no "summary" field.',
      ],
    })
  })

  it('binds a Text shared by two templates when both have the field', () => {
    const result = bindQuotedNames(
      surface(
        [
          { id: 'root', component: 'Column', children: ['a', 'b'] },
          { id: 'a', component: 'List', children: { path: '/rows', componentId: 'label' } },
          { id: 'b', component: 'List', children: { path: '/others', componentId: 'label' } },
          { id: 'label', component: 'Text', text: '$summary' },
        ],
        { ...ROWS, others: [{ summary: 'C' }] }
      )
    )
    expect(result.ok).toBe(true)
    if (!result.ok) return
    expect(componentsOf(result.messages)[3].text).toEqual({ '@path': 'summary' })
  })

  it('rejects a cycle that runs through a template', () => {
    const messages = surface(
      [
        { id: 'root', component: 'List', children: { path: '/rows', componentId: 'row' } },
        { id: 'row', component: 'Card', child: 'root' },
      ],
      ROWS
    )
    expect(bindQuotedNames(messages)).toMatchObject({ ok: false, code: 'invalid' })
  })

  it('rejects a wide template graph through the shared walk before binding anything, quickly', () => {
    const components: Component[] = [{ id: 'root', component: 'Column', children: ['c0'] }]
    for (let level = 0; level < 7; level++) {
      const lists = Array.from({ length: 10 }, (_, i) => `l${level}_${i}`)
      components.push({ id: `c${level}`, component: 'Column', children: lists })
      for (const list of lists) {
        components.push({
          id: list,
          component: 'List',
          children: { path: '/rows', componentId: `c${level + 1}` },
        })
      }
    }
    components.push({ id: 'c7', component: 'Text', text: '$summary' })
    const started = performance.now()
    const result = bindQuotedNames(surface(components, ROWS))
    expect(performance.now() - started).toBeLessThan(500)
    expect(result).toMatchObject({ ok: false, code: 'too_many' })
  })

  it('finds children only in the catalog child properties, not in an event payload that names a component', () => {
    const result = bindQuotedNames(
      surface(
        [
          { id: 'root', component: 'Column', children: ['choose', 'items'] },
          {
            id: 'choose',
            component: 'Button',
            child: 'choose_label',
            action: { event: { name: 'choose', context: { child: 'row' } } },
          },
          { id: 'choose_label', component: 'Text', text: 'Choose' },
          { id: 'items', component: 'List', children: { path: '/rows', componentId: 'row' } },
          { id: 'row', component: 'Text', text: '$summary' },
        ],
        ROWS
      )
    )
    expect(result.ok).toBe(true)
    if (!result.ok) return
    expect(componentsOf(result.messages).find((c) => c.id === 'row')?.text).toEqual({
      '@path': 'summary',
    })
  })

  it('does not change the messages it was given', () => {
    const messages = surface(list({ id: 'row', component: 'Text', text: '$summary' }), ROWS)
    const before = JSON.stringify(messages)
    bindQuotedNames(messages)
    expect(JSON.stringify(messages)).toBe(before)
  })
})
