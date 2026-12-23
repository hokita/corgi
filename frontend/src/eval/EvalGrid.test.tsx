import { describe, expect, it } from 'vitest'
import { render, screen, within } from '@testing-library/react'
import EvalGrid from './EvalGrid'
import type { GridEntry } from './EvalGrid'
import type { OutputMode } from '../outputMode'

function entry(id: string, mode: OutputMode, run: string, reply: string): GridEntry {
  return {
    id,
    mode,
    run,
    prompt: `prompt ${id}`,
    message: {
      content: reply,
      parts: [{ id: 'p0', index: 0, type: 'text', text: reply }],
    },
  }
}

const entries: GridEntry[] = [
  entry('P01', 'tools', 'r1', 'tools reply'),
  entry('P01', 'openui', 'r1', 'openui reply'),
  entry('P01', 'a2ui', 'r1', 'a2ui reply'),
  entry('P01', 'openui', 'r2', 'second run reply'),
  entry('P02', 'tools', 'r1', 'chart reply'),
]

describe('EvalGrid', () => {
  it('renders one column per mode with MessageList for each record', () => {
    render(<EvalGrid entries={entries} run="r1" blind={false} />)
    const row = screen.getByRole('region', { name: 'P01' })
    expect(within(row).getByText('prompt P01', { selector: 'h2 *' })).toBeInTheDocument()
    const columns = within(row).getAllByRole('article')
    expect(columns.map((c) => c.getAttribute('aria-label'))).toEqual([
      'Tools',
      'OpenUI Lang',
      'A2UI',
    ])
    expect(within(columns[1]).getByText('openui reply')).toBeInTheDocument()
    expect(within(columns[1]).getAllByText('prompt P01').length).toBeGreaterThan(0)
  })

  it('shows only the selected run', () => {
    render(<EvalGrid entries={entries} run="r2" blind={false} />)
    expect(screen.getByText('second run reply')).toBeInTheDocument()
    expect(screen.queryByText('openui reply')).not.toBeInTheDocument()
    expect(screen.queryByRole('region', { name: 'P02' })).not.toBeInTheDocument()
  })

  it('hides mode names and mode badges when blind, with the key folded away', () => {
    render(<EvalGrid entries={entries} run="r1" blind />)
    const row = screen.getByRole('region', { name: 'P01' })
    const labels = within(row)
      .getAllByRole('article')
      .map((c) => c.getAttribute('aria-label'))
    expect([...labels].sort()).toEqual(['A', 'B', 'C'])
    expect(within(row).queryByTestId('mode-badge')).not.toBeInTheDocument()
    expect(within(row).queryByText('OpenUI Lang')).not.toBeInTheDocument()
    expect(screen.getByText('Key')).toBeInTheDocument()
  })

  it('keeps the same blind order for the same prompt and run', () => {
    const order = () => {
      const { unmount } = render(<EvalGrid entries={entries} run="r1" blind />)
      const text = screen
        .getAllByRole('article')
        .map((c) => c.textContent)
        .join('|')
      unmount()
      return text
    }
    expect(order()).toBe(order())
  })
})
