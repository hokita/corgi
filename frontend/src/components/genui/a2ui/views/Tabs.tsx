import { useId, useState } from 'react'
import type { A2uiViewProps } from './context'
import { childOf } from './children'
import { A2uiChildren } from './Node'
import { weightStyle } from './weight'
import { isRecord, resolvedText } from './values'

export default function TabsView({ props, data, ancestors }: A2uiViewProps) {
  const [selected, setSelected] = useState(0)
  const base = useId()
  const tabs = Array.isArray(props.tabs) ? props.tabs.filter(isRecord) : []
  const current = tabs[Math.min(selected, tabs.length - 1)]
  return (
    <div data-a2ui="Tabs" style={weightStyle(props)} className="min-w-0">
      <div role="tablist" className="flex gap-1 overflow-x-auto border-b border-gray-200">
        {tabs.map((tab, index) => (
          <button
            key={index}
            type="button"
            role="tab"
            id={`${base}-tab-${index}`}
            aria-selected={index === selected}
            aria-controls={`${base}-panel`}
            onClick={() => setSelected(index)}
            className={`shrink-0 px-3 py-1.5 text-sm ${index === selected ? 'border-b-2 border-blue-600 font-semibold text-blue-700' : 'text-gray-600'}`}
          >
            {resolvedText(tab.title, data)}
          </button>
        ))}
      </div>
      {current && (
        <div
          role="tabpanel"
          id={`${base}-panel`}
          aria-labelledby={`${base}-tab-${selected}`}
          className="pt-2"
        >
          <A2uiChildren items={childOf(current.child, data)} ancestors={ancestors} />
        </div>
      )}
    </div>
  )
}
