import { readFileSync } from 'node:fs'
import { resolve } from 'node:path'
import { describe, expect, it } from 'vitest'
import { openUIBlockNames, openUIComponentNames, openUISummary } from './openuiProgram'

function fixture(name: string): string {
  return readFileSync(resolve(__dirname, 'fixtures/openui-library', name), 'utf8')
}

describe('openUISummary', () => {
  it('lists the visible text of the program, not its ids or syntax', () => {
    const summary = openUISummary(fixture('card-form.txt'))
    expect(summary).toContain('Plan Your 3-Day Kyoto Trip')
    expect(summary).toContain('Budget Level')
    expect(summary).toContain('Moderate')
    expect(summary).toContain('Submit Trip Details')
    expect(summary).not.toContain('kyoto_trip_form')
    expect(summary).not.toContain('RadioGroup')
    expect(summary).not.toContain('budgetRadio')
  })

  it('keeps table cells and source titles', () => {
    const summary = openUISummary(fixture('card-sources.txt'))
    expect(summary).toContain('Cable-knit gloves')
    expect(summary).toContain('1980')
    expect(summary).toContain('Gloves for men')
  })

  it('is at most 2,000 characters', () => {
    const names = Array.from({ length: 60 }, (_, i) => `t${i}`)
    const source = [
      `root = Card([${names.join(', ')}])`,
      ...names.map((name) => `${name} = TextContent("${name} ${'word '.repeat(20)}")`),
    ].join('\n')
    expect(openUISummary(source).length).toBeLessThanOrEqual(2000)
    expect(openUISummary(source).endsWith('…')).toBe(true)
  })
})

describe('openUIComponentNames', () => {
  it('lists every component of the program in order', () => {
    expect(openUIComponentNames(fixture('card-sources.txt'))).toEqual([
      'Card',
      'CardHeader',
      'Table',
      'Col',
      'Col',
      'Buttons',
      'Button',
      'Button',
      'FollowUpBlock',
      'FollowUpItem',
    ])
  })

  it('is empty for a block that does not parse', () => {
    expect(openUIComponentNames('root = Card([')).toEqual([])
  })
})

describe('openUIBlockNames', () => {
  it('lists every component of a kind a Card, TabItem or AccordionItem can hold', () => {
    expect(openUIBlockNames(fixture('card-steps.txt'))).toEqual([
      'CardHeader',
      'Callout',
      'Steps',
      'Accordion',
      'TextContent',
      'Diagram',
      'FollowUpBlock',
    ])
  })

  it('leaves out the root Card and item-level components such as RadioItem', () => {
    const names = openUIBlockNames(fixture('card-form.txt'))
    expect(names).toEqual(['CardHeader', 'Form', 'Buttons', 'FollowUpBlock'])
  })
})
