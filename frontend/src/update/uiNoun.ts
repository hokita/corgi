export type UiNoun = 'table' | 'chart' | 'diagram' | 'content'

export function uiNoun(component: string): UiNoun {
  if (component === 'table') return 'table'
  if (component.endsWith('chart') && component !== 'flowchart') return 'chart'
  if (component === 'flowchart' || component.endsWith('diagram')) return 'diagram'
  return 'content'
}
