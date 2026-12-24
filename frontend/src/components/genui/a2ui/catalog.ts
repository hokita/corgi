import { z } from 'zod'
import {
  ButtonApi,
  CardApi,
  Catalog,
  CheckBoxApi,
  ChoicePickerApi,
  ColumnApi,
  DateTimeInputApi,
  DividerApi,
  IconApi,
  ListApi,
  RowApi,
  SliderApi,
  TabsApi,
  TextApi,
  TextFieldApi,
} from '@a2ui/web_core/v1_0'
import type { ComponentApi } from '@a2ui/web_core/v1_0'
import catalogDocument from '../../../ui/a2ui-agent-catalog.json'
import { A2UI_FUNCTIONS } from './functions'

export const A2UI_CATALOG_ID = catalogDocument.catalogId

export const CORGI_A2UI_COMPONENTS = [
  'Table',
  'Chart',
  'Diagram',
  'Sequence',
  'Flashcards',
] as const
export type CorgiA2uiComponent = (typeof CORGI_A2UI_COMPONENTS)[number]

export function isCorgiA2uiComponent(name: string): name is CorgiA2uiComponent {
  return (CORGI_A2UI_COMPONENTS as readonly string[]).includes(name)
}

const BASIC_APIS: ComponentApi[] = [
  TextApi,
  IconApi,
  RowApi,
  ColumnApi,
  ListApi,
  CardApi,
  TabsApi,
  DividerApi,
  ButtonApi,
  TextFieldApi,
  CheckBoxApi,
  ChoicePickerApi,
  SliderApi,
  DateTimeInputApi,
]

const CORGI_APIS: ComponentApi[] = CORGI_A2UI_COMPONENTS.map((name) => ({
  name,
  schema: z.looseObject({}),
}))

export function a2uiCatalog(): Catalog<ComponentApi> {
  return new Catalog(A2UI_CATALOG_ID, '1.0', [...BASIC_APIS, ...CORGI_APIS], A2UI_FUNCTIONS)
}
