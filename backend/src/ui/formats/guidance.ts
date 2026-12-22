export function blockGuidance(guidance: string): string {
  return guidance.replace(/(a)fter calling it/gi, '$1fter the block')
}
