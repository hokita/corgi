import React from 'react'
import ReactDOM from 'react-dom/client'
import '../index.css'
import EvalGrid from './EvalGrid'
import type { GridEntry } from './EvalGrid'
import { gridChoice } from './gridChoice'

const grids = import.meta.glob<GridEntry[]>('../../eval-data/*.json', { import: 'default' })
const choice = gridChoice(Object.keys(grids), window.location.search)
const root = ReactDOM.createRoot(document.getElementById('root')!)

if (!choice.file) {
  root.render(
    <p className="p-4 text-sm">
      No eval grid found. Run <code>npm run mode-eval</code> in backend. Grids:{' '}
      {choice.names.join(', ') || 'none'}
    </p>
  )
} else {
  void grids[choice.file]().then((entries) =>
    root.render(
      <React.StrictMode>
        <EvalGrid entries={entries} run={choice.run} blind={choice.blind} />
      </React.StrictMode>
    )
  )
}
