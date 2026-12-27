import type { ReactNode } from 'react'
import { safeHttpsUrl } from '@shared-ui/links'

interface Props {
  href: unknown
  children: ReactNode
}

export default function ExternalLink({ href, children }: Props) {
  const safe = safeHttpsUrl(href)
  if (!safe) return <span>{children}</span>
  return (
    <a
      href={safe}
      target="_blank"
      rel="noopener noreferrer"
      referrerPolicy="no-referrer"
      className="text-blue-600 underline underline-offset-2"
    >
      {children}
      <span className="ml-1 text-xs text-gray-500 no-underline">({new URL(safe).hostname})</span>
    </a>
  )
}
