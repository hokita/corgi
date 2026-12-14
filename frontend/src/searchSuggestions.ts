const BLOCKED_ELEMENTS = new Set([
  'script',
  'iframe',
  'frame',
  'frameset',
  'object',
  'embed',
  'form',
  'input',
  'button',
  'textarea',
  'select',
  'link',
  'meta',
  'base',
  'foreignobject',
  'animate',
  'animatemotion',
  'animatetransform',
  'set',
])

const URL_ATTRIBUTES = new Set(['href', 'xlink:href', 'src', 'srcset', 'action', 'formaction'])

function isWebUrl(value: string): boolean {
  return /^https?:\/\//i.test(value.trim())
}

function cleanElement(element: Element): void {
  for (const attribute of Array.from(element.attributes)) {
    const name = attribute.name.toLowerCase()
    if (name.startsWith('on')) element.removeAttributeNode(attribute)
    else if (URL_ATTRIBUTES.has(name) && !isWebUrl(attribute.value))
      element.removeAttributeNode(attribute)
  }
  if (element.localName === 'a' && element.hasAttribute('href')) {
    element.setAttribute('target', '_blank')
    element.setAttribute('rel', 'noopener noreferrer')
  }
}

export function sanitizeSearchSuggestions(html: string): DocumentFragment {
  const template = document.createElement('template')
  template.innerHTML = html
  const fragment = template.content
  for (const element of Array.from(fragment.querySelectorAll('*'))) {
    if (BLOCKED_ELEMENTS.has(element.localName.toLowerCase())) element.remove()
  }
  for (const element of Array.from(fragment.querySelectorAll('*'))) cleanElement(element)
  return fragment
}
