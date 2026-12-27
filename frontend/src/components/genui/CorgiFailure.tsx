import { corgiFailureNotice, corgiOutline } from '@shared-ui/catalog'
import type { CorgiBlockName } from '@shared-ui/catalog'
import MarkdownMessage from '../MarkdownMessage'

export default function CorgiFailure({ name, value }: { name: CorgiBlockName; value: unknown }) {
  const outline = corgiOutline(name, value)
  return (
    <div data-testid="corgi-failure" className="min-w-0">
      <p className="text-xs italic text-gray-500">{corgiFailureNotice(name)}</p>
      {outline && <MarkdownMessage content={outline} externalLinks explicitLinksOnly />}
    </div>
  )
}
