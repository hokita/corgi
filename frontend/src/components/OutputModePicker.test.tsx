import { fireEvent, render, screen } from '@testing-library/react'
import { describe, expect, it, vi } from 'vitest'
import OutputModePicker from './OutputModePicker'
import ModeBadge from './ModeBadge'

const ALL = ['tools', 'openui', 'a2ui'] as const

describe('OutputModePicker', () => {
  it('is not rendered when only tools is available', () => {
    const { container } = render(
      <OutputModePicker value="tools" modes={['tools']} onChange={vi.fn()} />
    )
    expect(container).toBeEmptyDOMElement()
  })

  it('shows the current mode on a closed chip', () => {
    render(<OutputModePicker value="openui" modes={[...ALL]} onChange={vi.fn()} />)
    expect(screen.getByRole('button', { name: /output mode: openui lang/i })).toBeInTheDocument()
    expect(screen.queryByRole('dialog')).not.toBeInTheDocument()
  })

  it('marks the chip with a chevron icon instead of a text caret', () => {
    render(<OutputModePicker value="tools" modes={[...ALL]} onChange={vi.fn()} />)
    const chip = screen.getByRole('button', { name: /output mode/i })
    expect(chip).not.toHaveTextContent('▾')
    expect(chip.querySelector('svg[data-icon="chevron-down"]')).not.toBeNull()
  })

  it('sizes its text from the type scale, not pixel values', () => {
    const { container } = render(
      <OutputModePicker value="tools" modes={[...ALL]} onChange={vi.fn()} />
    )
    fireEvent.click(screen.getByRole('button', { name: /output mode/i }))
    expect(container.innerHTML).not.toMatch(/text-\[\d+px\]/)
  })

  it('opens a dialog with one radio per mode and the help text', () => {
    render(<OutputModePicker value="tools" modes={[...ALL]} onChange={vi.fn()} />)
    fireEvent.click(screen.getByRole('button', { name: /output mode/i }))
    const dialog = screen.getByRole('dialog', { name: 'Output mode' })
    expect(dialog).toHaveTextContent('Output mode for this chat')
    expect(screen.getAllByRole('radio').map((r) => r.textContent)).toEqual([
      'ToolsCurrent Generative UI (default)',
      'OpenUI LangModel writes an openui-lang block',
      'A2UIModel writes A2UI 1.0 messages',
    ])
    expect(screen.getByRole('radio', { name: /tools/i })).toHaveAttribute('aria-checked', 'true')
    expect(dialog).toHaveTextContent(
      'Applies to your next message. Earlier answers keep how they were made.'
    )
  })

  it('offers only the available modes', () => {
    render(<OutputModePicker value="tools" modes={['tools', 'a2ui']} onChange={vi.fn()} />)
    fireEvent.click(screen.getByRole('button', { name: /output mode/i }))
    expect(screen.getAllByRole('radio')).toHaveLength(2)
  })

  it('selecting a mode calls onChange and closes', () => {
    const onChange = vi.fn()
    render(<OutputModePicker value="tools" modes={[...ALL]} onChange={onChange} />)
    fireEvent.click(screen.getByRole('button', { name: /output mode/i }))
    fireEvent.click(screen.getByRole('radio', { name: /openui lang/i }))
    expect(onChange).toHaveBeenCalledWith('openui')
    expect(screen.queryByRole('dialog')).not.toBeInTheDocument()
  })

  it('closes on Escape and on a click outside', () => {
    render(<OutputModePicker value="tools" modes={[...ALL]} onChange={vi.fn()} />)
    fireEvent.click(screen.getByRole('button', { name: /output mode/i }))
    fireEvent.keyDown(document, { key: 'Escape' })
    expect(screen.queryByRole('dialog')).not.toBeInTheDocument()
    fireEvent.click(screen.getByRole('button', { name: /output mode/i }))
    fireEvent.mouseDown(document.body)
    expect(screen.queryByRole('dialog')).not.toBeInTheDocument()
  })

  it('cannot be opened while disabled', () => {
    render(<OutputModePicker value="tools" modes={[...ALL]} onChange={vi.fn()} disabled />)
    const chip = screen.getByRole('button', { name: /output mode/i })
    expect(chip).toBeDisabled()
  })
})

describe('ModeBadge', () => {
  it('renders nothing for tools or a missing mode', () => {
    expect(render(<ModeBadge mode="tools" />).container).toBeEmptyDOMElement()
    expect(render(<ModeBadge mode={undefined} />).container).toBeEmptyDOMElement()
  })

  it('names a non-default mode', () => {
    render(<ModeBadge mode="a2ui" />)
    expect(screen.getByTestId('mode-badge')).toHaveTextContent('A2UI')
  })
})

describe('OutputModePicker contrast', () => {
  it('draws the footnote in gray-500 so it is readable', () => {
    render(<OutputModePicker value="tools" modes={[...ALL]} onChange={vi.fn()} />)
    fireEvent.click(screen.getByRole('button', { name: /output mode/i }))
    expect(screen.getByText(/^Applies to your next message/)).toHaveClass('text-gray-500')
  })
})

describe('ModeBadge size', () => {
  it('uses the smallest step of the type scale', () => {
    render(<ModeBadge mode="openui" />)
    const badge = screen.getByTestId('mode-badge')
    expect(badge).toHaveClass('text-xs')
    expect(badge.className).not.toMatch(/text-\[\d+px\]/)
  })
})
