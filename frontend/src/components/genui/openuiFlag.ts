export function openUiLibraryEnabled(
  value: string | undefined = import.meta.env.VITE_GENUI_OPENUI_LIBRARY
): boolean {
  return value === 'chat'
}
