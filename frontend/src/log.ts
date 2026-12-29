type Fields = Record<string, unknown>

export const log = {
  error: (event: string, fields: Fields = {}) => console.error(event, fields),
}
