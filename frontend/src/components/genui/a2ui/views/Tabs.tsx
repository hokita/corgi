import { useId, useState } from 'react'
import type { A2uiViewProps } from './context'
import { childOf, tabsOf } from './children'
import { A2uiChildren } from './Node'
import { weightStyle } from './weight'
import { resolvedText } from './values'

export default function TabsView({ props, data, ancestors }: A2uiViewProps) {
  const [selected, setSelected] = useState(0)
  const base = useId()
  const tabs = tabsOf(props.tabs)
  const active = Math.min(selected, tabs.length - 1)
  return (
    <div data-a2ui="Tabs" style={weightStyle(props)} className="min-w-0">
      <div role="tablist" className="flex gap-1 overflow-x-auto border-b border-gray-200">
        {tabs.map((tab, index) => (
          <button
            key={index}
            type="button"
            role="tab"
            id={`${base}-tab-${index}`}
            aria-selected={index === active}
            aria-controls={`${base}-panel-${index}`}
            onClick={() => setSelected(index)}
            className={`shrink-0 px-3 py-1.5 text-sm ${index === active ? 'border-b-2 border-blue-600 font-semibold text-blue-700' : 'text-gray-600'}`}
          >
            {resolvedText(tab.title, data)}
          </button>
        ))}
      </div>
      {tabs.map((tab, index) => (
        <div
          key={index}
          role="tabpanel"
          id={`${base}-panel-${index}`}
          aria-labelledby={`${base}-tab-${index}`}
          hidden={index !== active}
          className="pt-2"
        >
          <A2uiChildren items={childOf(tab.child, data)} ancestors={ancestors} />
        </div>
      ))}
    </div>
  )
}
