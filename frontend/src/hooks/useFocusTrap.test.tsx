import { useRef } from 'react'
import { render, screen } from '@testing-library/react'
import { describe, expect, it } from 'vitest'
import { useFocusTrap } from './useFocusTrap'

function Trapped() {
  const containerRef = useRef<HTMLDivElement>(null)
  const firstRef = useRef<HTMLButtonElement>(null)
  useFocusTrap(containerRef, firstRef)
  return (
    <>
      <button>Outside</button>
      <div ref={containerRef}>
        <button ref={firstRef}>First</button>
        <button>Second</button>
      </div>
    </>
  )
}

describe('useFocusTrap', () => {
  it('moves focus to the initial element when it mounts', () => {
    render(<Trapped />)
    expect(screen.getByText('First')).toHaveFocus()
  })

  it('keeps focus that moves inside the container', () => {
    render(<Trapped />)
    screen.getByText('Second').focus()
    expect(screen.getByText('Second')).toHaveFocus()
  })

  it('brings focus that leaves the container back to the initial element', () => {
    render(<Trapped />)
    screen.getByText('Outside').focus()
    expect(screen.getByText('First')).toHaveFocus()
  })

  it('stops trapping focus once it unmounts', () => {
    const { unmount } = render(<Trapped />)
    unmount()
    const outside = document.createElement('button')
    document.body.append(outside)
    outside.focus()
    expect(outside).toHaveFocus()
    outside.remove()
  })
})
