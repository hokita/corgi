import Button from './Button'

interface Props {
  items: string[]
  selectedItem?: string
  disabled: boolean
  onSelect: (item: string) => void
}

export default function SuggestionButtons({ items, selectedItem, disabled, onSelect }: Props) {
  return (
    <div className="flex flex-wrap gap-2 mt-1.5 max-w-[80%]">
      {items.map((item) => {
        const isSelected = item === selectedItem
        return (
          <Button
            key={item}
            variant={isSelected ? 'primary' : 'secondary'}
            data-testid={`suggestion-chip-${item}`}
            aria-pressed={isSelected}
            onClick={() => !disabled && onSelect(item)}
            disabled={disabled}
            className="px-3 py-1 text-sm"
          >
            {item}
          </Button>
        )
      })}
    </div>
  )
}
