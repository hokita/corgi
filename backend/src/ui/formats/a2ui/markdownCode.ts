interface Fence {
  char: string
  length: number
}

interface Run {
  start: number
  length: number
  escaped: boolean
}

function indentOf(line: string): number {
  let index = 0
  while (index < line.length && line[index] === ' ') index++
  return index
}

function runLength(text: string, start: number, char: string): number {
  let end = start
  while (end < text.length && text[end] === char) end++
  return end - start
}

function isBlank(line: string): boolean {
  for (const char of line) if (char !== ' ' && char !== '\t') return false
  return true
}

function fenceOpening(line: string): Fence | undefined {
  const indent = indentOf(line)
  if (indent > 3) return undefined
  const char = line[indent]
  if (char !== '`' && char !== '~') return undefined
  const length = runLength(line, indent, char)
  if (length < 3) return undefined
  if (char === '`' && line.indexOf('`', indent + length) !== -1) return undefined
  return { char, length }
}

function closesFence(line: string, fence: Fence): boolean {
  const indent = indentOf(line)
  if (indent > 3 || line[indent] !== fence.char) return false
  const length = runLength(line, indent, fence.char)
  return length >= fence.length && isBlank(line.slice(indent + length))
}

function backtickRuns(text: string): Run[] {
  const runs: Run[] = []
  let backslashes = 0
  let index = 0
  while (index < text.length) {
    const char = text[index]
    if (char === '`') {
      const length = runLength(text, index, '`')
      runs.push({ start: index, length, escaped: backslashes % 2 === 1 })
      index += length
      backslashes = 0
      continue
    }
    backslashes = char === '\\' ? backslashes + 1 : 0
    index++
  }
  return runs
}

function withoutCodeSpans(text: string): string {
  const runs = backtickRuns(text)
  const closers = new Map<number, number[]>()
  runs.forEach((run, index) => {
    const list = closers.get(run.length)
    if (list) list.push(index)
    else closers.set(run.length, [index])
  })
  const next = new Map<number, number>()
  const parts: string[] = []
  let copied = 0
  let index = 0
  while (index < runs.length) {
    const run = runs[index]
    const length = run.escaped ? run.length - 1 : run.length
    const list = closers.get(length) ?? []
    let cursor = next.get(length) ?? 0
    while (cursor < list.length && list[cursor] <= index) cursor++
    next.set(length, cursor)
    if (length === 0 || cursor === list.length) {
      index++
      continue
    }
    const closer = runs[list[cursor]]
    parts.push(text.slice(copied, run.start + run.length - length), ' ')
    copied = closer.start + closer.length
    index = list[cursor] + 1
  }
  parts.push(text.slice(copied))
  return parts.join('')
}

function lines(text: string): string[] {
  const out: string[] = []
  let start = 0
  let index = 0
  while (index < text.length) {
    const char = text[index]
    if (char === '\n' || char === '\r') {
      out.push(text.slice(start, index))
      index += char === '\r' && text[index + 1] === '\n' ? 2 : 1
      start = index
    } else {
      index++
    }
  }
  out.push(text.slice(start))
  return out
}

export function withoutCode(text: string): string {
  const out: string[] = []
  let paragraph: string[] = []
  let fence: Fence | undefined
  const flush = () => {
    if (paragraph.length > 0) out.push(withoutCodeSpans(paragraph.join('\n')))
    paragraph = []
  }
  for (const line of lines(text)) {
    if (fence) {
      if (closesFence(line, fence)) fence = undefined
      continue
    }
    const opening = fenceOpening(line)
    if (opening) {
      flush()
      out.push(' ')
      fence = opening
    } else if (isBlank(line)) {
      flush()
      out.push(line)
    } else {
      paragraph.push(line)
    }
  }
  flush()
  return out.join('\n')
}
