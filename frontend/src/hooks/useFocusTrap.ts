import { useEffect } from 'react'
import type { RefObject } from 'react'

export function useFocusTrap(
  containerRef: RefObject<HTMLElement | null>,
  initialRef: RefObject<HTMLElement | null>
): void {
  useEffect(() => {
    initialRef.current?.focus()
    function keepFocusInside(e: FocusEvent) {
      const inside = e.target instanceof Node && containerRef.current?.contains(e.target)
      if (!inside) initialRef.current?.focus()
    }
    document.addEventListener('focusin', keepFocusInside)
    return () => document.removeEventListener('focusin', keepFocusInside)
  }, [containerRef, initialRef])
}
