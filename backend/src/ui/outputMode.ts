export type OutputMode = 'tools' | 'openui' | 'a2ui'

export const OUTPUT_MODES: readonly OutputMode[] = ['tools', 'openui', 'a2ui']

export function enabledOutputModes(value: string | undefined): OutputMode[] {
  const requested = (value ?? '').split(',').map((name) => name.trim())
  return OUTPUT_MODES.filter((mode) => mode === 'tools' || requested.includes(mode))
}

export function resolveOutputMode(value: unknown, enabled: readonly OutputMode[]): OutputMode {
  return enabled.find((mode) => mode === value) ?? 'tools'
}
