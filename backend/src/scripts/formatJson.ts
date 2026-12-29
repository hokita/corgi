import { format, resolveConfig } from 'prettier'

export async function formatJson(value: unknown, filepath: string): Promise<string> {
  return format(JSON.stringify(value), { ...(await resolveConfig(filepath)), filepath })
}
