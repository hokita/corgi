import { useId, useState } from 'react'
import type { A2uiViewProps } from './context'
import { useA2uiEnvironment } from './context'
import { weightStyle } from './weight'
import { isRecord, resolved, resolvedText, useBinding } from './values'

const FIELD =
  'w-full min-w-0 rounded-lg border border-gray-300 bg-white px-2.5 py-1.5 text-sm text-gray-900 disabled:bg-gray-50 disabled:text-gray-500'
const LABEL = 'block text-xs font-medium text-gray-700'

const asText = (value: unknown): string =>
  typeof value === 'string' ? value : typeof value === 'number' ? String(value) : ''
const asBoolean = (value: unknown): boolean => value === true
const asNumber = (value: unknown): number =>
  typeof value === 'number' && Number.isFinite(value) ? value : Number.NaN
const asStrings = (value: unknown): string[] =>
  Array.isArray(value) ? value.filter((item): item is string => typeof item === 'string') : []

export function TextFieldView({ props, data }: A2uiViewProps) {
  const { interactive } = useA2uiEnvironment()
  const id = useId()
  const [value, setValue] = useBinding(props.value, data, asText)
  const label = resolvedText(props.label, data)
  const placeholder = resolvedText(props.placeholder, data) || undefined
  const common = { id, value, placeholder, disabled: !interactive, className: FIELD }
  return (
    <div data-a2ui="TextField" style={weightStyle(props)} className="flex min-w-0 flex-col gap-1">
      <label htmlFor={id} className={LABEL}>
        {label}
      </label>
      {props.variant === 'longText' ? (
        <textarea {...common} rows={3} onChange={(event) => setValue(event.target.value)} />
      ) : (
        <input
          {...common}
          type={
            props.variant === 'obscured'
              ? 'password'
              : props.variant === 'number'
                ? 'number'
                : 'text'
          }
          onChange={(event) => setValue(event.target.value)}
        />
      )}
    </div>
  )
}

export function CheckBoxView({ props, data }: A2uiViewProps) {
  const { interactive } = useA2uiEnvironment()
  const [checked, setChecked] = useBinding(props.value, data, asBoolean)
  return (
    <label
      data-a2ui="CheckBox"
      style={weightStyle(props)}
      className="flex min-w-0 items-center gap-2 text-sm text-gray-900"
    >
      <input
        type="checkbox"
        checked={checked}
        disabled={!interactive}
        onChange={(event) => setChecked(event.target.checked)}
        className="h-4 w-4 accent-blue-600"
      />
      <span>{resolvedText(props.label, data)}</span>
    </label>
  )
}

interface Option {
  label: string
  value: string
}

function optionsOf(value: unknown, data: A2uiViewProps['data']): Option[] {
  if (!Array.isArray(value)) return []
  return value
    .filter(isRecord)
    .filter((option) => typeof option.value === 'string')
    .map((option) => ({ label: resolvedText(option.label, data), value: option.value as string }))
}

export function ChoicePickerView({ props, data }: A2uiViewProps) {
  const { interactive } = useA2uiEnvironment()
  const name = useId()
  const [filter, setFilter] = useState('')
  const [selected, setSelected] = useBinding(props.value, data, asStrings)
  const label = resolvedText(props.label, data)
  const single = props.variant !== 'multipleSelection'
  const chips = props.displayStyle === 'chips'
  const options = optionsOf(props.options, data).filter((option) =>
    option.label.toLowerCase().includes(filter.trim().toLowerCase())
  )
  const toggle = (value: string, on: boolean) => {
    if (single) setSelected([value])
    else
      setSelected(
        on
          ? [...selected.filter((item) => item !== value), value]
          : selected.filter((item) => item !== value)
      )
  }
  return (
    <div
      data-a2ui="ChoicePicker"
      role={single ? 'radiogroup' : 'group'}
      aria-label={label || undefined}
      style={weightStyle(props)}
      className="flex min-w-0 flex-col gap-1.5"
    >
      {label && <span className={LABEL}>{label}</span>}
      {props.filterable === true && (
        <input
          type="search"
          aria-label={`Filter ${label}`.trim()}
          value={filter}
          onChange={(event) => setFilter(event.target.value)}
          className={FIELD}
        />
      )}
      <div className={chips ? 'flex flex-wrap gap-1.5' : 'flex flex-col gap-1'}>
        {options.map((option) => {
          const on = selected.includes(option.value)
          return (
            <label
              key={option.value}
              className={
                chips
                  ? `inline-flex items-center gap-1.5 rounded-full border px-3 py-1 text-sm ${on ? 'border-blue-600 bg-blue-50 text-blue-800' : 'border-gray-300 text-gray-800'}`
                  : 'flex items-center gap-2 text-sm text-gray-900'
              }
            >
              <input
                type={single ? 'radio' : 'checkbox'}
                name={name}
                value={option.value}
                checked={on}
                disabled={!interactive}
                onChange={(event) => toggle(option.value, event.target.checked)}
                className={chips ? 'sr-only' : 'h-4 w-4 accent-blue-600'}
              />
              <span>{option.label}</span>
            </label>
          )
        })}
      </div>
    </div>
  )
}

function sliderStep(steps: unknown, min: number, max: number): number | 'any' {
  return typeof steps === 'number' && Number.isInteger(steps) && steps >= 1 && max > min
    ? (max - min) / steps
    : 'any'
}

export function SliderView({ props, data }: A2uiViewProps) {
  const { interactive } = useA2uiEnvironment()
  const id = useId()
  const min = typeof props.min === 'number' ? props.min : 0
  const max = typeof props.max === 'number' ? props.max : 100
  const step = sliderStep(props.steps, min, max)
  const [raw, setValue] = useBinding(props.value, data, asNumber)
  const value = Number.isNaN(raw) ? min : raw
  const snap = (next: number) =>
    step === 'any' ? next : Number((min + Math.round((next - min) / step) * step).toFixed(10))
  return (
    <div data-a2ui="Slider" style={weightStyle(props)} className="flex min-w-0 flex-col gap-1">
      <label htmlFor={id} className={`${LABEL} flex justify-between`}>
        <span>{resolvedText(props.label, data)}</span>
        <span aria-hidden className="tabular-nums text-gray-500">
          {value}
        </span>
      </label>
      <input
        id={id}
        type="range"
        min={min}
        max={max}
        step={step}
        value={value}
        disabled={!interactive}
        onChange={(event) => setValue(snap(Number(event.target.value)))}
        className="w-full accent-blue-600"
      />
    </div>
  )
}

type DateKind = 'date' | 'time' | 'datetime-local'

function dateKind(props: Record<string, unknown>): DateKind | undefined {
  const time = props.enableTime === true
  const date = typeof props.enableDate === 'boolean' ? props.enableDate : !time
  if (date && time) return 'datetime-local'
  if (date) return 'date'
  return time ? 'time' : undefined
}

function forInput(value: string, kind: DateKind): string {
  if (kind === 'date') return value.slice(0, 10)
  if (kind === 'datetime-local') return value.slice(0, 16)
  const match = /(\d{2}:\d{2})/.exec(value)
  return match ? match[1] : ''
}

export function DateTimeInputView({ props, data }: A2uiViewProps) {
  const { interactive } = useA2uiEnvironment()
  const id = useId()
  const kind = dateKind(props)
  const [value, setValue] = useBinding(props.value, data, asText)
  const label = resolvedText(props.label, data)
  const limit = (bound: unknown, inputKind: DateKind) => {
    const text = resolved(bound, data)
    return typeof text === 'string' && text ? forInput(text, inputKind) : undefined
  }
  return (
    <div
      data-a2ui="DateTimeInput"
      style={weightStyle(props)}
      className="flex min-w-0 flex-col gap-1"
    >
      {kind ? (
        <>
          <label htmlFor={id} className={LABEL}>
            {label}
          </label>
          <input
            id={id}
            type={kind}
            value={forInput(value, kind)}
            min={limit(props.min, kind)}
            max={limit(props.max, kind)}
            disabled={!interactive}
            onChange={(event) => setValue(event.target.value)}
            className={FIELD}
          />
        </>
      ) : (
        <span className={LABEL}>{label}</span>
      )}
    </div>
  )
}
