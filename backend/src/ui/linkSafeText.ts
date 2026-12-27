import { safeHttpsUrl } from './shared/links'

const FENCE = /^ {0,3}(`{3,}|~{3,})/
const CODE_SPAN = /(`+)[\s\S]*?[^`]\1(?!`)|(`+)\2(?!`)/g
const MARKDOWN_LINK = /(!?)\[([^\]\n]*)\]\(\s*<?([^)\s>]*)>?(?:\s+(?:"[^"\n]*"|'[^'\n]*'))?\s*\)/g
const AUTOLINK = /<([a-z][a-z0-9+.-]*:[^<>\s]*)>/gi

function rewriteLinks(text: string): string {
  return text
    .replace(MARKDOWN_LINK, (link, _image, label: string, target: string) =>
      safeHttpsUrl(target) ? link : label
    )
    .replace(AUTOLINK, (link, url: string) => (safeHttpsUrl(url) ? link : url))
}

function outsideCodeSpans(text: string): string {
  let out = ''
  let last = 0
  for (const span of text.matchAll(CODE_SPAN)) {
    out += rewriteLinks(text.slice(last, span.index)) + span[0]
    last = span.index + span[0].length
  }
  return out + rewriteLinks(text.slice(last))
}

export function linkSafeText(markdown: string): string {
  const out: string[] = []
  let prose: string[] = []
  let fence: string | undefined
  const flush = () => {
    if (prose.length > 0) out.push(outsideCodeSpans(prose.join('\n')))
    prose = []
  }
  for (const line of markdown.split('\n')) {
    const marker = FENCE.exec(line)?.[1]
    if (fence) {
      out.push(line)
      if (marker && marker[0] === fence[0] && marker.length >= fence.length) fence = undefined
    } else if (marker) {
      flush()
      out.push(line)
      fence = marker
    } else {
      prose.push(line)
    }
  }
  flush()
  return out.join('\n')
}
