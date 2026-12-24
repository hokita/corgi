import { FontAwesomeIcon } from '@fortawesome/react-fontawesome'
import type { A2uiViewProps } from './context'
import { A2UI_ICONS, MUTED_A2UI_ICONS } from './icons'
import { weightStyle } from './weight'
import { isRecord, resolved, resolvedText } from './values'

export default function IconView({ props, data }: A2uiViewProps) {
  const name = props.name
  if (isRecord(name) && 'svgPath' in name) {
    const path = resolvedText(name.svgPath, data)
    return (
      <svg
        data-a2ui="Icon"
        viewBox="0 0 24 24"
        aria-hidden
        className="h-4 w-4 shrink-0 fill-current text-gray-700"
        style={weightStyle(props)}
      >
        <path d={path} />
      </svg>
    )
  }
  const key = resolved(name, data)
  const icon = typeof key === 'string' ? A2UI_ICONS[key] : undefined
  if (!icon) return null
  return (
    <span data-a2ui="Icon" style={weightStyle(props)} className="inline-flex shrink-0">
      <FontAwesomeIcon
        icon={icon}
        aria-hidden
        className={`h-4 w-4 ${MUTED_A2UI_ICONS.has(key as string) ? 'text-gray-300' : 'text-gray-700'}`}
      />
    </span>
  )
}
