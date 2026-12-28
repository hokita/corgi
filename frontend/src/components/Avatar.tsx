import { useState } from 'react'
import { FontAwesomeIcon } from '@fortawesome/react-fontawesome'
import { faCircleUser } from '@fortawesome/free-solid-svg-icons'
import { accountName } from '../account'
import type { Account } from '../account'

export default function Avatar({ account }: { account: Account }) {
  const [broken, setBroken] = useState(false)
  if (!account.photoURL || broken) {
    return (
      <FontAwesomeIcon
        icon={faCircleUser}
        data-testid="avatar-fallback"
        aria-hidden="true"
        className="text-3xl text-gray-600 shrink-0"
      />
    )
  }
  return (
    <img
      src={account.photoURL}
      alt={accountName(account)}
      onError={() => setBroken(true)}
      className="w-8 h-8 rounded-full shrink-0"
    />
  )
}
