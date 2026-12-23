export const CORGI_A2UI_AGENT_CATALOG_ID = 'https://corgi-8732c.web.app/a2ui/catalog/v2.json'

export const A2UI_COMMON_TYPES_URL = 'https://a2ui.org/specification/v1_0/common_types.json'

export const A2UI_BASIC_COMPONENTS = [
  'Text',
  'Icon',
  'Row',
  'Column',
  'List',
  'Card',
  'Tabs',
  'Divider',
  'Button',
  'TextField',
  'CheckBox',
  'ChoicePicker',
  'Slider',
  'DateTimeInput',
] as const

export const CORGI_A2UI_COMPONENTS = [
  'Table',
  'Chart',
  'Diagram',
  'Sequence',
  'Flashcards',
] as const

export const A2UI_CHECK_FUNCTIONS = ['required', 'regex', 'length', 'numeric', 'email'] as const

export const A2UI_COMMON_TYPES = [
  'ComponentId',
  'AccessibilityAttributes',
  'Extensions',
  'Child',
  'ChildList',
  'DataBinding',
  'DynamicString',
  'DynamicNumber',
  'DynamicBoolean',
  'DynamicStringList',
  'DynamicValue',
  'FunctionCall',
  'Action',
] as const

export type A2uiBasicComponent = (typeof A2UI_BASIC_COMPONENTS)[number]
export type CorgiA2uiComponent = (typeof CORGI_A2UI_COMPONENTS)[number]
export type A2uiCommonType = (typeof A2UI_COMMON_TYPES)[number]
