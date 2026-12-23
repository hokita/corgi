export interface GridChoice {
  file: string | undefined
  names: string[]
  run: string
  blind: boolean
}

function nameOf(file: string): string {
  return file.slice(file.lastIndexOf('/') + 1).replace(/\.json$/, '')
}

export function gridChoice(files: string[], search: string): GridChoice {
  const query = new URLSearchParams(search)
  const sorted = [...files].sort((a, b) => nameOf(a).localeCompare(nameOf(b)))
  const wanted = query.get('grid')
  const file = wanted ? sorted.find((f) => nameOf(f) === wanted) : sorted[sorted.length - 1]
  return {
    file,
    names: sorted.map(nameOf),
    run: query.get('run') ?? 'r1',
    blind: query.get('blind') === '1',
  }
}
