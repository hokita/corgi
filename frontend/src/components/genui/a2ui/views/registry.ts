import type { ComponentType } from 'react'
import type { A2uiViewProps } from './context'
import ButtonView from './Button'
import CorgiCardView from './Corgi'
import IconView from './Icon'
import {
  CheckBoxView,
  ChoicePickerView,
  DateTimeInputView,
  SliderView,
  TextFieldView,
} from './inputs'
import { CardView, ColumnView, DividerView, ListView, RowView } from './Layout'
import TabsView from './Tabs'
import TextView from './Text'

export const A2UI_VIEWS: Record<string, ComponentType<A2uiViewProps>> = {
  Text: TextView,
  Icon: IconView,
  Row: RowView,
  Column: ColumnView,
  List: ListView,
  Card: CardView,
  Tabs: TabsView,
  Divider: DividerView,
  Button: ButtonView,
  TextField: TextFieldView,
  CheckBox: CheckBoxView,
  ChoicePicker: ChoicePickerView,
  Slider: SliderView,
  DateTimeInput: DateTimeInputView,
  Table: CorgiCardView,
  Chart: CorgiCardView,
  Diagram: CorgiCardView,
  Sequence: CorgiCardView,
  Flashcards: CorgiCardView,
}

export const A2UI_CONTROLS: ReadonlySet<string> = new Set([
  'Button',
  'TextField',
  'CheckBox',
  'ChoicePicker',
  'Slider',
  'DateTimeInput',
])
