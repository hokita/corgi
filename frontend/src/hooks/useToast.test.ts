import { act, renderHook } from '@testing-library/react'
import { afterEach, describe, expect, it, vi } from 'vitest'
import { useToast } from './useToast'

afterEach(() => {
  vi.useRealTimers()
})

describe('useToast', () => {
  it('shows a toast and hides it after the duration', () => {
    vi.useFakeTimers()
    const { result } = renderHook(() => useToast(4000))
    act(() => result.current.showToast('Failed to send message'))
    expect(result.current.toast).toBe('Failed to send message')
    act(() => vi.advanceTimersByTime(4000))
    expect(result.current.toast).toBeNull()
  })

  it('restarts the timer when a new toast replaces the old one', () => {
    vi.useFakeTimers()
    const { result } = renderHook(() => useToast(4000))
    act(() => result.current.showToast('first'))
    act(() => vi.advanceTimersByTime(3000))
    act(() => result.current.showToast('second'))
    expect(vi.getTimerCount()).toBe(1)
    act(() => vi.advanceTimersByTime(3000))
    expect(result.current.toast).toBe('second')
  })

  it('leaves no timer pending after it unmounts with a toast showing', () => {
    vi.useFakeTimers()
    const { result, unmount } = renderHook(() => useToast(4000))
    act(() => result.current.showToast('Failed to load messages'))
    expect(vi.getTimerCount()).toBe(1)
    unmount()
    expect(vi.getTimerCount()).toBe(0)
  })
})
