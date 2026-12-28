import type { User } from 'firebase/auth'

export type Account = Pick<User, 'displayName' | 'photoURL' | 'email'>

export function accountName(account: Account): string {
  return account.displayName ?? account.email ?? 'Account'
}
