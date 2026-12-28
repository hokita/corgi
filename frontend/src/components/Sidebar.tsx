import SidebarPanel from './SidebarPanel'
import type { SidebarPanelProps } from './SidebarPanel'

export default function Sidebar(props: SidebarPanelProps) {
  return (
    <nav
      aria-label="Conversations"
      className="hidden lg:flex flex-col w-68 shrink-0 border-r border-gray-200 bg-gray-50"
    >
      <SidebarPanel {...props} />
    </nav>
  )
}
