import { render, screen, fireEvent } from '@testing-library/react'
import { describe, it, expect, vi } from 'vitest'
import SuggestionButtons from './SuggestionButtons'

describe('SuggestionButtons', () => {
  it('renders all button labels', () => {
    render(<SuggestionButtons items={['Yes', 'No']} disabled={false} onSelect={() => {}} />)
    expect(screen.getByText('Yes')).toBeInTheDocument()
    expect(screen.getByText('No')).toBeInTheDocument()
  })

  it('calls onSelect with the label when an active button is clicked', () => {
    const onSelect = vi.fn()
    render(<SuggestionButtons items={['Yes', 'No']} disabled={false} onSelect={onSelect} />)
    fireEvent.click(screen.getByText('Yes'))
    expect(onSelect).toHaveBeenCalledWith('Yes')
  })

  it('does not call onSelect when disabled', () => {
    const onSelect = vi.fn()
    render(<SuggestionButtons items={['Yes', 'No']} disabled={true} onSelect={onSelect} />)
    fireEvent.click(screen.getByText('Yes'))
    expect(onSelect).not.toHaveBeenCalled()
  })

  it('marks the selected item as pressed and fills it with the accent', () => {
    render(
      <SuggestionButtons
        items={['Yes', 'No']}
        selectedItem="Yes"
        disabled={true}
        onSelect={() => {}}
      />
    )
    const selected = screen.getByRole('button', { name: 'Yes' })
    expect(selected).toHaveAttribute('aria-pressed', 'true')
    expect(selected.className).toContain('bg-accent')
  })

  it('keeps non-selected items readable when disabled', () => {
    render(
      <SuggestionButtons
        items={['Yes', 'No']}
        selectedItem="Yes"
        disabled={true}
        onSelect={() => {}}
      />
    )
    const other = screen.getByRole('button', { name: 'No' })
    expect(other).toHaveAttribute('aria-pressed', 'false')
    expect(other.className).toContain('disabled:text-gray-500')
  })

  it('shows every item as an outlined button when not disabled', () => {
    render(<SuggestionButtons items={['Yes', 'No']} disabled={false} onSelect={() => {}} />)
    for (const name of ['Yes', 'No']) {
      const button = screen.getByRole('button', { name })
      expect(button).toHaveAttribute('aria-pressed', 'false')
      expect(button.className).toContain('border-gray-300')
    }
  })

  it('identifies each chip with a data-testid keyed by its label', () => {
    render(<SuggestionButtons items={['Yes', 'No']} disabled={false} onSelect={() => {}} />)
    expect(screen.getByTestId('suggestion-chip-Yes')).toHaveTextContent('Yes')
    expect(screen.getByTestId('suggestion-chip-No')).toHaveTextContent('No')
  })
})
