import type { SourcesPart } from '../types'

export default function SourcesBlock({ part }: { part: SourcesPart }) {
  return (
    <div data-testid="sources" className="flex flex-col gap-1.5 w-full max-w-full">
      <div className="flex flex-wrap gap-1.5">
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
      {part.attribution && (
        <iframe
          title="Google Search Suggestions"
          sandbox="allow-popups allow-popups-to-escape-sandbox"
          srcDoc={`<base target="_blank">${part.attribution.html}`}
          className="w-full h-16 border-0"
        />
      )}
    </div>
  )
}
