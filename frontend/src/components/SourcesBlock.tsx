import type { SourcesPart } from '../types'
import SearchSuggestions from './SearchSuggestions'

export default function SourcesBlock({ part }: { part: SourcesPart }) {
  return (
    <div data-testid="sources" className="flex flex-col gap-1.5 w-full max-w-full">
      <div data-testid="source-chips" className="flex flex-wrap gap-1.5">
        {part.sources.map((source) => (
          <a
            key={source.url}
            href={source.url}
            target="_blank"
            rel="noopener noreferrer"
            className="inline-flex items-center gap-1 max-w-full px-2.5 py-1 rounded-full border border-gray-200 bg-white text-xs text-gray-800 hover:bg-gray-50"
          >
            <span className="truncate max-w-[12rem]">{source.title}</span>
            {source.domain && source.domain !== source.title && (
              <span className="text-gray-500 truncate">{source.domain}</span>
            )}
          </a>
        ))}
      </div>
      {part.attribution && <SearchSuggestions html={part.attribution.html} />}
    </div>
  )
}
