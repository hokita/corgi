import { render, screen, fireEvent } from '@testing-library/react'
import { describe, it, expect, vi } from 'vitest'
import UpdateBar from './UpdateBar'

describe('UpdateBar', () => {
  it('announces the new version and calls onReload on Reload', () => {
    const onReload = vi.fn()
    render(<UpdateBar onReload={onReload} />)
    expect(screen.getByRole('status')).toHaveTextContent('A new version of corgi is ready')
    fireEvent.click(screen.getByRole('button', { name: 'Reload' }))
    expect(onReload).toHaveBeenCalledOnce()
  })
})
