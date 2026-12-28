import { signOut } from 'firebase/auth'
import { auth } from '../firebase'
import { BUILD_ID } from '../buildId'
import Avatar from './Avatar'
import { accountName } from '../account'
import type { Account } from '../account'

export default function SidebarFooter({ account }: { account: Account }) {
  return (
    <div className="flex items-center gap-3 p-4">
      <Avatar account={account} />
      <div className="flex-1 min-w-0">
        <div className="truncate text-sm text-gray-900">{accountName(account)}</div>
        <div className="text-xs text-gray-600">Build {BUILD_ID}</div>
      </div>
      <button
        type="button"
        onClick={() => signOut(auth)}
        className="shrink-0 bg-transparent border-none px-0 text-sm text-gray-700 underline cursor-pointer rounded-control hover:text-gray-900 focus-visible:outline-2 focus-visible:outline-offset-2 focus-visible:outline-accent"
      >
        Sign out
      </button>
    </div>
  )
}
