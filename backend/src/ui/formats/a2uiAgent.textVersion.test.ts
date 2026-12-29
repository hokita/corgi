import { describe, expect, it } from 'vitest'
import { a2uiAgentFormat } from './a2uiAgent'

const ANSWER = [
  'surface("answer")',
  'root = Column([intro, rents])',
  'intro = Text("Rents in two cities.")',
  'rents = Table(title="Average monthly rent", columns=[{label: "City"}], rows=[{cells: ["Tokyo"]}, {cells: ["Osaka"]}])',
].join('\n')

function textVersionOf(source: string): string {
  return a2uiAgentFormat.decode(source).textVersion?.() ?? ''
}

describe('a2uiAgentFormat text version of a block that does not compile', () => {
  it('keeps the statements written before a block was cut off', () => {
    const cutOff = ANSWER.slice(0, ANSWER.indexOf('{cells: ["Osaka"'))
    expect(a2uiAgentFormat.decode(cutOff).ok).toBe(false)
    expect(textVersionOf(cutOff)).toBe('Rents in two cities.')
  })

  it('keeps the statements before a broken last statement', () => {
    const broken = ANSWER.replace('rows=[{cells: ["Tokyo"]}, ', 'rows=[{cells: ["Tokyo"]},, ')
    expect(a2uiAgentFormat.decode(broken).ok).toBe(false)
    expect(textVersionOf(broken)).toBe('Rents in two cities.')
  })

  it('has no text version when no statement is complete', () => {
    expect(textVersionOf('surface("answer")\nroot = Table(title="Average')).toBe('')
  })
})
