import { describe, expect, it } from 'vitest'
import { failedBlock } from './blockRenderer'
import { a2uiAgentFormat } from '../ui/formats/a2uiAgent'

const CUT_OFF = [
  'surface("answer")',
  'root = Column([intro, rents])',
  'intro = Text("Rents in two cities.")',
  'rents = Table(title="Average monthly rent", columns=[{label: "City"}], rows=[{cells: ["To',
].join('\n')

describe('the fallback notice of a format with text versions', () => {
  it('shows the text version it promises', () => {
    const [notice] = failedBlock(CUT_OFF, a2uiAgentFormat, 'unclosed').items
    expect(notice).toMatchObject({
      type: 'notice',
      text: "Couldn't show this as UI, so here is a text version.",
      fallbackText: 'Rents in two cities.',
    })
  })

  it('promises no text version when there is none', () => {
    const [notice] = failedBlock(
      'surface("answer")\nroot = Table(title="Average',
      a2uiAgentFormat,
      'unclosed'
    ).items
    expect(notice).toMatchObject({ type: 'notice', text: "Couldn't show this as UI." })
    expect(notice).not.toHaveProperty('fallbackText')
  })
})
