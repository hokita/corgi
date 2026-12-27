import { useCallback, useEffect, useState } from 'react'
import { api } from '../api'
import type { Conversation } from '../types'

export type ConversationListStatus = 'loading' | 'error' | 'ready'

export function useConversationList() {
  const [conversations, setConversations] = useState<Conversation[]>([])
  const [status, setStatus] = useState<ConversationListStatus>('loading')

  const fetchList = useCallback(() => {
    api
      .listConversations()
      .then((list) => {
        setConversations(list)
        setStatus('ready')
      })
      .catch(() => setStatus('error'))
  }, [])

  useEffect(fetchList, [fetchList])

  const retry = useCallback(() => {
    setStatus('loading')
    fetchList()
  }, [fetchList])

  return { conversations, setConversations, status, retry }
}
