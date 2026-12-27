interface Props {
  onReload: () => void
}

export default function UpdateBar({ onReload }: Props) {
  return (
    <div
      role="status"
      className="mx-3 mb-2 flex items-center justify-between gap-3 rounded-container bg-gray-900 px-3.5 py-2 text-sm text-white shadow-sm"
    >
      <span>A new version of corgi is ready</span>
      <button
        type="button"
        onClick={onReload}
        className="shrink-0 cursor-pointer rounded-full bg-white px-3 py-1 text-sm font-semibold text-gray-900 hover:bg-gray-100"
      >
        Reload
      </button>
    </div>
  )
}
