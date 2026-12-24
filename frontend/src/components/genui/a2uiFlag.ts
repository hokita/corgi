export function a2uiCatalogEnabled(
  value: string | undefined = import.meta.env.VITE_GENUI_A2UI_CATALOG
): boolean {
  return value === 'basic'
}
