import { useCallback, useEffect, useRef } from 'react'

const AT_BOTTOM_PX = 40
const SCROLL_UP_KEYS = new Set(['ArrowUp', 'PageUp', 'Home'])

interface FollowState {
  following: boolean
  lastTop: number
  scrollingUp: boolean
  dragging: boolean
  touchY: number | null
}

function userScrollsUp(state: FollowState, list: HTMLElement) {
  if (list.scrollHeight <= list.clientHeight) return
  state.scrollingUp = true
  state.following = false
}

function editing(target: EventTarget | null) {
  return (
    target instanceof HTMLElement &&
    (target.isContentEditable || ['INPUT', 'TEXTAREA', 'SELECT'].includes(target.tagName))
  )
}

function keyScrollsList(target: EventTarget | null, list: HTMLElement) {
  if (editing(target)) return false
  if (target instanceof Node && list.contains(target)) return true
  return target === document || target === document.body || target === document.documentElement
}

function scrollKey(e: KeyboardEvent) {
  return SCROLL_UP_KEYS.has(e.key) || (e.key === ' ' && e.shiftKey)
}

export function useBottomFollow() {
  const listRef = useRef<HTMLDivElement>(null)
  const stateRef = useRef<FollowState>({
    following: true,
    lastTop: 0,
    scrollingUp: false,
    dragging: false,
    touchY: null,
  })

  const pin = useCallback((resume: boolean) => {
    const state = stateRef.current
    if (resume) state.following = true
    const list = listRef.current
    if (state.following && list) list.scrollTop = list.scrollHeight
  }, [])

  useEffect(() => {
    const state = stateRef.current
    function handleKeyDown(e: KeyboardEvent) {
      const list = listRef.current
      if (list && scrollKey(e) && keyScrollsList(e.target, list)) userScrollsUp(state, list)
    }
    function stopDragging() {
      state.dragging = false
    }
    function repin() {
      pin(false)
    }
    const viewport = window.visualViewport
    document.addEventListener('keydown', handleKeyDown)
    document.addEventListener('pointerup', stopDragging)
    document.addEventListener('pointercancel', stopDragging)
    viewport?.addEventListener('resize', repin)
    return () => {
      document.removeEventListener('keydown', handleKeyDown)
      document.removeEventListener('pointerup', stopDragging)
      document.removeEventListener('pointercancel', stopDragging)
      viewport?.removeEventListener('resize', repin)
    }
  }, [pin])

  const handlers = {
    onScroll(e: React.UIEvent<HTMLDivElement>) {
      const state = stateRef.current
      const list = e.currentTarget
      const atBottom = list.scrollHeight - list.scrollTop - list.clientHeight <= AT_BOTTOM_PX
      const movedUp = list.scrollTop < state.lastTop
      state.lastTop = list.scrollTop
      if (movedUp && state.dragging) userScrollsUp(state, list)
      if (!movedUp) state.scrollingUp = false
      if (atBottom && !state.scrollingUp) state.following = true
    },
    onWheel(e: React.WheelEvent<HTMLDivElement>) {
      if (e.deltaY < 0) userScrollsUp(stateRef.current, e.currentTarget)
    },
    onTouchStart(e: React.TouchEvent<HTMLDivElement>) {
      stateRef.current.touchY = e.touches[0]?.clientY ?? null
    },
    onTouchMove(e: React.TouchEvent<HTMLDivElement>) {
      const state = stateRef.current
      const y = e.touches[0]?.clientY ?? null
      if (y !== null && state.touchY !== null && y > state.touchY)
        userScrollsUp(state, e.currentTarget)
      state.touchY = y
    },
    onPointerDown(e: React.PointerEvent<HTMLDivElement>) {
      if (e.target === e.currentTarget) stateRef.current.dragging = true
    },
  }

  return { listRef, pin, handlers }
}
