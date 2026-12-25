export interface NumberToken {
  start: number
  end: number
  value: number
  precision: number
}

const MINUS = new Set(['-', '−'])
const CURRENCY = new Set(['¥', '$', '€', '£', '₩'])

function isDigit(char: string | undefined): boolean {
  return char !== undefined && char >= '0' && char <= '9'
}

function isLetter(char: string | undefined): boolean {
  return char !== undefined && char.toLowerCase() !== char.toUpperCase()
}

function digitsEnd(text: string, start: number, grouped: boolean): number {
  let end = start
  while (isDigit(text[end]) || (grouped && text[end] === ',' && isDigit(text[end + 1]))) end++
  return end
}

function signedStart(text: string, body: number): number | undefined {
  let index = body
  while (index > 0 && CURRENCY.has(text[index - 1])) index--
  if (index > 0 && MINUS.has(text[index - 1])) {
    const before = text[index - 2]
    if (isLetter(before)) return undefined
    if (!isDigit(before)) index--
  }
  return isLetter(text[index - 1]) ? undefined : index
}

interface Body {
  end: number
  literal: string
  fractionDigits: number
  exponent: number
}

function readBody(text: string, start: number): Body | undefined {
  const integerEnd = digitsEnd(text, start, true)
  let end = integerEnd
  let fractionDigits = 0
  if (text[end] === '.' && isDigit(text[end + 1])) {
    const fractionEnd = digitsEnd(text, end + 1, false)
    fractionDigits = fractionEnd - end - 1
    end = fractionEnd
  }
  if (end === integerEnd && integerEnd === start) return undefined
  if (text[end] === '.' && (isDigit(text[end + 1]) || text[end + 1] === '.')) return undefined
  let exponent = 0
  if (text[end] === 'e' || text[end] === 'E') {
    const signed = text[end + 1] === '+' || text[end + 1] === '-'
    const exponentStart = end + (signed ? 2 : 1)
    const exponentEnd = digitsEnd(text, exponentStart, false)
    if (exponentEnd > exponentStart) {
      exponent = Number(text.slice(end + 1, exponentEnd))
      end = exponentEnd
    }
  }
  return {
    end,
    literal: text.slice(start, end).split(',').join(''),
    fractionDigits,
    exponent,
  }
}

export function numberTokens(text: string): NumberToken[] | undefined {
  const tokens: NumberToken[] = []
  let index = 0
  while (index < text.length) {
    const leadingPoint =
      text[index] === '.' && isDigit(text[index + 1]) && !isDigit(text[index - 1])
    if (!isDigit(text[index]) && !leadingPoint) {
      index++
      continue
    }
    const body = readBody(text, index)
    const start = signedStart(text, index)
    if (!body || start === undefined) return undefined
    const negative = MINUS.has(text[start])
    tokens.push({
      start,
      end: body.end,
      value: Number(`${negative ? '-' : ''}${body.literal}`),
      precision: 10 ** (body.exponent - body.fractionDigits),
    })
    index = body.end
  }
  return tokens
}

export function precisionOf(value: number): number {
  const tokens = numberTokens(String(Math.abs(value)))
  return tokens?.length === 1 ? tokens[0].precision : 1
}
