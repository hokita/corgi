export type OutputMode = 'tools' | 'openui' | 'a2ui'

const OUTPUT_MODES: readonly OutputMode[] = ['tools', 'openui', 'a2ui']

export const OUTPUT_MODE_LABEL: Record<OutputMode, string> = {
  tools: 'Tools',
  openui: 'OpenUI Lang',
  a2ui: 'A2UI',
}

export const OUTPUT_MODE_DESCRIPTION: Record<OutputMode, string> = {
  tools: 'Current Generative UI (default)',
  openui: 'Model writes an openui-lang block',
  a2ui: 'Model writes A2UI 1.0 messages',
}

export function showsModeBadge(mode: OutputMode | undefined): mode is 'openui' | 'a2ui' {
  return mode !== undefined && mode !== 'tools'
}

export function availableOutputModes(
  value: string | undefined = import.meta.env.VITE_GENUI_OUTPUT_MODES
): OutputMode[] {
  const requested = (value ?? '').split(',').map((name) => name.trim())
  return OUTPUT_MODES.filter((mode) => mode === 'tools' || requested.includes(mode))
}

export function resolveOutputMode(
  value: OutputMode | undefined,
  available: readonly OutputMode[]
): OutputMode {
  return available.find((mode) => mode === value) ?? 'tools'
}
