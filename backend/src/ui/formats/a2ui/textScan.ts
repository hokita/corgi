function isLetter(char: string | undefined): boolean {
  return char !== undefined && ((char >= 'a' && char <= 'z') || (char >= 'A' && char <= 'Z'))
}

function isDigit(char: string | undefined): boolean {
  return char !== undefined && char >= '0' && char <= '9'
}

function isSchemeChar(char: string | undefined): boolean {
  return isLetter(char) || isDigit(char) || char === '+' || char === '.' || char === '-'
}

function isWordChar(char: string | undefined): boolean {
  return isLetter(char) || isDigit(char) || char === '_'
}

const WHITESPACE = /\s/

function isSpace(char: string | undefined): boolean {
  return char !== undefined && WHITESPACE.test(char)
}

function schemeEnd(text: string, start: number): number {
  let end = start + 1
  while (isSchemeChar(text[end])) end++
  return end
}

function autolinkBodyEnd(text: string, start: number): number {
  let end = start
  while (end < text.length && text[end] !== '>' && !isSpace(text[end])) end++
  return end
}

const BARE_URL_STOP = new Set(['<', '>', '(', ')', '[', ']', '"', "'"])

function bareUrlEnd(text: string, start: number): number {
  let end = start
  while (end < text.length && !BARE_URL_STOP.has(text[end]) && !isSpace(text[end])) end++
  return end
}

export function autolinkTargets(text: string): string[] {
  const out: string[] = []
  let index = text.indexOf('<')
  while (index !== -1) {
    let resume = index + 1
    if (isLetter(text[index + 1])) {
      const colon = schemeEnd(text, index + 1)
      if (text[colon] === ':') {
        const end = autolinkBodyEnd(text, colon + 1)
        if (text[end] === '>') out.push(text.slice(index + 1, end))
        resume = end
      }
    }
    index = text.indexOf('<', resume)
  }
  return out
}

export function bareUrls(text: string): string[] {
  const out: string[] = []
  let index = 0
  while (index < text.length) {
    if (!isLetter(text[index]) || isWordChar(text[index - 1])) {
      index++
      continue
    }
    const colon = schemeEnd(text, index)
    if (text.startsWith('://', colon)) {
      const end = bareUrlEnd(text, colon + 3)
      out.push(text.slice(index, end))
      index = end
    } else {
      index = colon
    }
  }
  return out
}

function digitsEnd(text: string, start: number): number {
  let end = start
  while (isDigit(text[end])) end++
  return end
}

export function isDecimalText(text: string): boolean {
  let index = text[0] === '+' || text[0] === '-' ? 1 : 0
  const integerEnd = digitsEnd(text, index)
  let digits = integerEnd - index
  index = integerEnd
  if (text[index] === '.') {
    const fractionEnd = digitsEnd(text, index + 1)
    digits += fractionEnd - index - 1
    index = fractionEnd
  }
  if (digits === 0) return false
  if (text[index] === 'e' || text[index] === 'E') {
    const signed = text[index + 1] === '+' || text[index + 1] === '-'
    const exponentStart = index + (signed ? 2 : 1)
    const exponentEnd = digitsEnd(text, exponentStart)
    if (exponentEnd === exponentStart) return false
    index = exponentEnd
  }
  return index === text.length
}
