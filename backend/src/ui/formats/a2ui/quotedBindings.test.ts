import { describe, expect, it } from 'vitest'
import { bindQuotedNames } from './quotedBindings'

type Component = Record<string, unknown>

function surface(components: Component[], dataModel: Record<string, unknown>) {
  return [
    {
      version: 'v1.0',
      createSurface: { surfaceId: 'answer', catalogId: 'c', components, dataModel },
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

  it('does not change the messages it was given', () => {
    const messages = surface(list({ id: 'row', component: 'Text', text: '$summary' }), ROWS)
    const before = JSON.stringify(messages)
    bindQuotedNames(messages)
    expect(JSON.stringify(messages)).toBe(before)
  })
})
