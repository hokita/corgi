import { Component } from 'react'
import type { ReactNode } from 'react'
import { FontAwesomeIcon } from '@fortawesome/react-fontawesome'
import { faRotateRight } from '@fortawesome/free-solid-svg-icons'
import { AppUpdateContext } from './AppUpdateContext'
import type { UiNoun } from './uiNoun'
import Button from '../components/Button'

interface Props {
  noun: UiNoun
  children: ReactNode
}

interface State {
  failed: boolean
}

export default class StaleChunkBoundary extends Component<Props, State> {
  static contextType = AppUpdateContext
  declare context: React.ContextType<typeof AppUpdateContext>
  state: State = { failed: false }

  static getDerivedStateFromError(): State {
    return { failed: true }
  }

  render() {
    if (!this.state.failed) return this.props.children
    return (
      <div
        data-testid="stale-chunk-card"
        className="flex flex-col items-start gap-2 rounded-container border border-gray-300 bg-white px-3.5 py-3 text-sm text-gray-700"
      >
        <span>This {this.props.noun} needs the latest version</span>
        <Button
          variant="primary"
          shape="round"
          onClick={() => this.context()}
          className="px-3 py-1 text-sm font-semibold"
        >
          <FontAwesomeIcon icon={faRotateRight} className="h-3 w-3" />
          Reload to show it
        </Button>
      </div>
    )
  }
}
