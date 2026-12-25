import type { Link, Parent, Root, RootContent } from 'mdast'

const EXPLICIT_LINK_START = new Set(['[', '<'])

function isBareLink(node: RootContent, source: string): node is Link {
  if (node.type !== 'link') return false
  const start = node.position?.start.offset
  return start === undefined || !EXPLICIT_LINK_START.has(source[start])
}

function unwrapBareLinks(parent: Parent, source: string): void {
  parent.children = parent.children.flatMap((child): RootContent[] =>
    isBareLink(child, source) ? child.children : [child]
  )
  for (const child of parent.children) if ('children' in child) unwrapBareLinks(child, source)
}

export default function remarkExplicitLinksOnly() {
  return (tree: Root, file: { value: unknown }) => unwrapBareLinks(tree, String(file.value))
}
