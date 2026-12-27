import type { ConversationListStatus } from '../hooks/useConversationList'

const LOADING_ROW_COUNT = 3

interface Props {
  status: ConversationListStatus
  isEmpty: boolean
  onRetry: () => void
}

export default function HistoryListState({ status, isEmpty, onRetry }: Props) {
  if (status === 'loading') return <LoadingRows />
  if (status === 'error') return <LoadError onRetry={onRetry} />
  if (isEmpty)
    return <div className="px-4 py-6 text-gray-500 text-center">No conversations yet</div>
  return null
}

function LoadingRows() {
  return (
    <div role="status" aria-label="Loading conversations">
      {Array.from({ length: LOADING_ROW_COUNT }, (_, i) => (
        <div
          key={i}
          aria-hidden="true"
          className="px-4 py-3 border-b border-gray-100 animate-pulse motion-reduce:animate-none"
        >
          <div className="h-4 my-1 w-3/4 rounded bg-gray-200" />
          <div className="h-3 mt-1.5 mb-0.5 w-12 rounded bg-gray-100" />
        </div>
      ))}
    </div>
  )
}

function LoadError({ onRetry }: { onRetry: () => void }) {
  return (
    <div role="alert" className="px-4 py-6 text-center">
      <p>Couldn&apos;t load your conversations.</p>
      <button
        onClick={onRetry}
        className="mt-3 px-4 py-2 bg-white border border-gray-300 rounded-lg text-sm font-medium cursor-pointer hover:bg-gray-50"
      >
        Retry
      </button>
    </div>
  )
}
