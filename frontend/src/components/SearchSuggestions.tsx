import { useEffect, useRef } from 'react'
import { sanitizeSearchSuggestions } from '../searchSuggestions'

export default function SearchSuggestions({ html }: { html: string }) {
  const host = useRef<HTMLDivElement>(null)

  useEffect(() => {
    const element = host.current
    if (!element) return
    const root = element.shadowRoot ?? element.attachShadow({ mode: 'open' })
    root.replaceChildren(sanitizeSearchSuggestions(html))
  }, [html])

  return (
    <div ref={host} role="region" aria-label="Google Search Suggestions" className="block w-full" />
  )
}
