import type { TableProps } from '../ui/shared/catalog'

export const WIDE_TABLE_PREFIX = '/wide-table'

export const STUB_WIDE_TABLE: TableProps = {
  title: 'Average monthly rent by year, one-bedroom',
  columns: [
    { label: 'City', align: null, format: null },
    { label: '2022 (JPY)', align: null, format: 'currency' },
    { label: '2023 (JPY)', align: null, format: 'currency' },
    { label: '2024 (JPY)', align: null, format: 'currency' },
    { label: '2025 (JPY)', align: null, format: 'currency' },
    { label: '2026 (JPY)', align: null, format: 'currency' },
    { label: 'Change since 2022', align: null, format: 'percent' },
    { label: 'Prefecture', align: null, format: null },
  ],
  rows: [
    { cells: ['Tokyo', 128000, 134000, 141000, 146000, 152000, 18.8, 'Tokyo'] },
    { cells: ['Yokohama', 104000, 108000, 112000, 115000, 118000, 13.5, 'Kanagawa'] },
    { cells: ['Osaka', 86000, 88000, 91000, 94000, 98000, 14.0, 'Osaka'] },
    { cells: ['Fukuoka', 70000, 72000, 75000, 77000, 79000, 12.9, 'Fukuoka'] },
  ],
  caption: 'Stub data for layout tests.',
}
