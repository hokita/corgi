import '@testing-library/jest-dom'

window.HTMLElement.prototype.scrollIntoView = () => {}

class NoResizeObserver {
  observe() {}
  unobserve() {}
  disconnect() {}
}

window.ResizeObserver ??= NoResizeObserver
