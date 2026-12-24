import MarkdownMessage from '../../../MarkdownMessage'
import type { A2uiViewProps } from './context'
import { weightStyle } from './weight'
import { resolvedText } from './values'

export default function TextView({ props, data }: A2uiViewProps) {
  const text = resolvedText(props.text, data)
  const caption = props.variant === 'caption'
  return (
    <div
      data-a2ui="Text"
      style={weightStyle(props)}
      className={caption ? 'min-w-0 text-xs text-gray-500' : 'min-w-0 text-sm text-gray-900'}
    >
      <MarkdownMessage content={text} externalLinks />
    </div>
  )
}
