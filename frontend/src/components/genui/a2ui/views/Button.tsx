import type { A2uiViewProps } from './context'
import { useA2uiEnvironment } from './context'
import { a2uiIntent } from './actions'
import { childOf } from './children'
import { A2uiChildren } from './Node'
import { weightStyle } from './weight'

const VARIANT: Record<string, string> = {
  primary: 'bg-blue-600 text-white hover:bg-blue-700 [&_*]:text-white',
  borderless: 'bg-transparent text-blue-700 underline-offset-2 hover:underline',
  default: 'border border-gray-300 bg-white text-gray-900 hover:bg-gray-50',
}

const LINK = 'border border-blue-200 bg-white text-blue-700 hover:bg-blue-50 [&_*]:text-blue-700'

export default function ButtonView({ props, data, ancestors }: A2uiViewProps) {
  const { interactive, onAction } = useA2uiEnvironment()
  const variant =
    typeof props.variant === 'string' && props.variant in VARIANT ? props.variant : 'default'
  const link = a2uiIntent(props.action, data)?.kind === 'link'
  const click = () => {
    if (!interactive) return
    const intent = a2uiIntent(props.action, data)
    if (intent?.kind === 'message') onAction(intent.action)
    if (intent?.kind === 'link') window.open(intent.url, '_blank', 'noopener,noreferrer')
  }
  return (
    <button
      type="button"
      data-a2ui="Button"
      style={weightStyle(props)}
      disabled={!interactive}
      onClick={click}
      className={`inline-flex min-h-9 items-center justify-center gap-1 rounded-lg px-3 py-1.5 text-sm font-medium disabled:cursor-default disabled:opacity-60 [&_p]:mb-0 ${link ? LINK : VARIANT[variant]}`}
    >
      <A2uiChildren items={childOf(props.child, data)} ancestors={ancestors} />
      {link && <span aria-hidden="true">↗</span>}
    </button>
  )
}
