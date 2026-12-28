import { getFirestore, Timestamp } from 'firebase-admin/firestore'
import type { EnglishMistakeData, EnglishMistakeDoc, GetMistakesParams } from '../models/api'
import type { AssistantMessageData, MessageStatus, Part } from '../core/parts'
import { OUTPUT_MODES } from '../ui/outputMode'
import { isAlreadyExists } from './firestoreErrors'
import type { OutputMode } from '../ui/outputMode'

export interface ConversationDoc {
  id: string
  uid: string
  title: string
  lastMessage: string
  createdAt: Timestamp
  updatedAt: Timestamp
  outputMode?: OutputMode
}

export interface FirestoreMessage {
  id: string
  role: 'user' | 'assistant'
  content: string
  createdAt: string
  suggestions?: string[]
  parts?: Part[]
  status?: MessageStatus
  replyId?: string
  outputMode?: OutputMode
}

export type { AssistantMessageData } from '../core/parts'

const MESSAGE_STATUSES: readonly string[] = ['complete', 'interrupted', 'error']

function isOutputMode(value: unknown): value is OutputMode {
  return OUTPUT_MODES.some((mode) => mode === value)
}

function isMessageStatus(value: unknown): value is MessageStatus {
  return typeof value === 'string' && MESSAGE_STATUSES.includes(value)
}

const ACTIVITY_STATUSES: readonly unknown[] = ['running', 'done', 'error']
const NOTICE_KINDS: readonly unknown[] = [
  'truncated',
  'repetition',
  'step_limit',
  'deadline',
  'ui_fallback',
]

function isCitation(value: unknown): boolean {
  return (
    typeof value === 'object' &&
    value !== null &&
    'title' in value &&
    typeof value.title === 'string' &&
    'url' in value &&
    typeof value.url === 'string' &&
    (!('domain' in value) || typeof value.domain === 'string')
  )
}

function isPart(value: unknown): value is Part {
  if (typeof value !== 'object' || value === null) return false
  if (!('id' in value) || typeof value.id !== 'string') return false
  if (!('index' in value) || typeof value.index !== 'number') return false
  if (!('type' in value)) return false
  switch (value.type) {
    case 'text':
      return 'text' in value && typeof value.text === 'string'
    case 'activity':
      return (
        'tool' in value &&
        typeof value.tool === 'string' &&
        'label' in value &&
        typeof value.label === 'string' &&
        'status' in value &&
        ACTIVITY_STATUSES.includes(value.status) &&
        (!('durationMs' in value) || typeof value.durationMs === 'number')
      )
    case 'reasoning':
      return (
        'summary' in value &&
        typeof value.summary === 'string' &&
        (!('durationMs' in value) || typeof value.durationMs === 'number')
      )
    case 'sources':
      return (
        'sources' in value &&
        Array.isArray(value.sources) &&
        value.sources.every(isCitation) &&
        (!('queries' in value) ||
          (Array.isArray(value.queries) && value.queries.every((q) => typeof q === 'string')))
      )
    case 'ui':
      return (
        'component' in value &&
        typeof value.component === 'string' &&
        'version' in value &&
        typeof value.version === 'number' &&
        'props' in value &&
        'fallbackText' in value &&
        typeof value.fallbackText === 'string'
      )
    case 'notice':
      return (
        'kind' in value &&
        NOTICE_KINDS.includes(value.kind) &&
        'text' in value &&
        typeof value.text === 'string' &&
        (!('source' in value) || typeof value.source === 'string') &&
        (!('fallbackText' in value) || typeof value.fallbackText === 'string')
      )
    default:
      return false
  }
}

function storedParts(value: unknown): Part[] | undefined {
  if (!Array.isArray(value) || !value.every(isPart)) return undefined
  return value
}

function legacyParts(content: string): Part[] {
  return content ? [{ id: 'p0', index: 0, type: 'text', text: content }] : []
}

function messagesRef(conversationId: string) {
  return getFirestore().collection('conversations').doc(conversationId).collection('messages')
}

export async function createConversation(
  uid: string,
  title: string,
  outputMode: OutputMode
): Promise<string> {
  const db = getFirestore()
  const ref = await db.collection('conversations').add({
    uid,
    title,
    outputMode,
    lastMessage: '',
    createdAt: Timestamp.now(),
    updatedAt: Timestamp.now(),
  })
  return ref.id
}

export interface ReservedConversation {
  id: string
  created: boolean
  title: string
}

export async function reserveConversation(
  uid: string,
  clientMessageId: string,
  outputMode: OutputMode,
  provisionalTitle: string
): Promise<ReservedConversation> {
  const id = `${uid}_${clientMessageId}`
  const ref = getFirestore().collection('conversations').doc(id)
  try {
    await ref.create({
      uid,
      title: provisionalTitle,
      outputMode,
      lastMessage: '',
      createdAt: Timestamp.now(),
      updatedAt: Timestamp.now(),
    })
    return { id, created: true, title: provisionalTitle }
  } catch (err) {
    if (!isAlreadyExists(err)) throw err
    const title = (await ref.get()).get('title')
    return { id, created: false, title: typeof title === 'string' ? title : '' }
  }
}

export async function setConversationTitle(conversationId: string, title: string): Promise<void> {
  await getFirestore().collection('conversations').doc(conversationId).update({ title })
}

export async function setConversationOutputMode(
  conversationId: string,
  outputMode: OutputMode
): Promise<void> {
  await getFirestore().collection('conversations').doc(conversationId).update({ outputMode })
}

export async function getConversation(
  conversationId: string,
  uid: string
): Promise<ConversationDoc | null> {
  const db = getFirestore()
  const doc = await db.collection('conversations').doc(conversationId).get()
  if (!doc.exists || doc.data()?.uid !== uid) return null
  return { id: doc.id, ...doc.data() } as ConversationDoc
}

export async function listConversations(uid: string): Promise<ConversationDoc[]> {
  const db = getFirestore()
  const snap = await db
    .collection('conversations')
    .where('uid', '==', uid)
    .orderBy('updatedAt', 'desc')
    .get()
  return snap.docs.map((d) => ({ id: d.id, ...d.data() }) as ConversationDoc)
}

export async function addMessage(
  conversationId: string,
  role: 'user' | 'assistant',
  content: string,
  suggestions?: string[]
): Promise<void> {
  const db = getFirestore()
  const data: Record<string, unknown> = { role, content, createdAt: Timestamp.now() }
  if (suggestions && suggestions.length > 0) data.suggestions = suggestions
  await db.collection('conversations').doc(conversationId).collection('messages').add(data)
}

export function newMessageId(conversationId: string): string {
  return messagesRef(conversationId).doc().id
}

export async function addUserMessage(
  conversationId: string,
  content: string,
  replyId: string,
  clientMessageId?: string
): Promise<void> {
  const data = { role: 'user', content, replyId, createdAt: Timestamp.now() }
  const messages = messagesRef(conversationId)
  await (clientMessageId ? messages.doc(clientMessageId).create(data) : messages.add(data))
}

export async function addAssistantMessage(
  conversationId: string,
  messageId: string,
  message: AssistantMessageData
): Promise<void> {
  const data: Record<string, unknown> = {
    role: 'assistant',
    schemaVersion: 2,
    content: message.content,
    parts: message.parts,
    status: message.status,
    createdAt: Timestamp.now(),
  }
  if (message.suggestions && message.suggestions.length > 0) data.suggestions = message.suggestions
  if (message.outputMode) data.outputMode = message.outputMode
  await messagesRef(conversationId).doc(messageId).set(data)
}

export async function getMessages(conversationId: string): Promise<FirestoreMessage[]> {
  const snap = await messagesRef(conversationId).orderBy('createdAt', 'asc').get()
  return snap.docs.map((d) => {
    const data = d.data() as Omit<
      FirestoreMessage,
      'id' | 'createdAt' | 'suggestions' | 'parts' | 'status'
    > & {
      createdAt: Timestamp
      suggestions?: unknown
      schemaVersion?: unknown
      parts?: unknown
      status?: unknown
      replyId?: unknown
      outputMode?: unknown
    }
    const msg: FirestoreMessage = {
      id: d.id,
      role: data.role,
      content: data.content,
      createdAt: data.createdAt.toDate().toISOString(),
    }
    if (Array.isArray(data.suggestions)) msg.suggestions = data.suggestions as string[]
    if (data.role === 'user' && typeof data.replyId === 'string') msg.replyId = data.replyId
    if (data.role === 'assistant') {
      msg.parts = (data.schemaVersion === 2 && storedParts(data.parts)) || legacyParts(data.content)
      if (isMessageStatus(data.status)) msg.status = data.status
      if (isOutputMode(data.outputMode)) msg.outputMode = data.outputMode
    }
    return msg
  })
}

export async function updateConversationLastMessage(
  conversationId: string,
  lastMessage: string
): Promise<void> {
  const db = getFirestore()
  await db.collection('conversations').doc(conversationId).update({
    lastMessage,
    updatedAt: Timestamp.now(),
  })
}

export async function requestTurnCancel(conversationId: string, replyId: string): Promise<void> {
  await getFirestore()
    .collection('conversations')
    .doc(conversationId)
    .update({ cancelledReplyId: replyId })
}

export function watchTurnCancel(
  conversationId: string,
  replyId: string,
  onCancel: () => void
): () => void {
  let cancelled = false
  return getFirestore()
    .collection('conversations')
    .doc(conversationId)
    .onSnapshot(
      (snap) => {
        if (cancelled || snap.get('cancelledReplyId') !== replyId) return
        cancelled = true
        onCancel()
      },
      (err) => console.error('[conversations] watching for a turn cancel failed', err)
    )
}

export async function deleteConversation(conversationId: string): Promise<void> {
  const db = getFirestore()
  const messagesSnap = await db
    .collection('conversations')
    .doc(conversationId)
    .collection('messages')
    .get()
  const batch = db.batch()
  messagesSnap.docs.forEach((d) => batch.delete(d.ref))
  batch.delete(db.collection('conversations').doc(conversationId))
  await batch.commit()
}

export async function listEnglishMistakes(
  uid: string,
  params: GetMistakesParams
): Promise<EnglishMistakeDoc[]> {
  const db = getFirestore()
  let query = db
    .collection('english_mistakes')
    .where('uid', '==', uid)
    .orderBy('createdAt', 'desc') as FirebaseFirestore.Query

  if (params.startDate) {
    query = query.where('createdAt', '>=', Timestamp.fromDate(new Date(params.startDate)))
  }
  if (params.endDate) {
    const end = new Date(params.endDate)
    end.setDate(end.getDate() + 1)
    query = query.where('createdAt', '<', Timestamp.fromDate(end))
  }

  const snap = await query.limit(params.limit ?? 50).get()
  let docs = snap.docs.map((d): EnglishMistakeDoc => {
    const data = d.data() as Omit<EnglishMistakeDoc, 'id' | 'createdAt'> & {
      createdAt: Timestamp
    }
    return {
      id: d.id,
      uid: data.uid,
      conversationId: data.conversationId,
      originalText: data.originalText,
      correctedText: data.correctedText,
      category: data.category,
      severity: data.severity,
      patternKey: data.patternKey,
      type: data.type,
      createdAt: data.createdAt.toDate().toISOString(),
    }
  })

  if (params.category) {
    docs = docs.filter((d) => d.category === params.category)
  }

  return docs
}

export async function saveEnglishMistake(
  uid: string,
  conversationId: string,
  data: EnglishMistakeData
): Promise<void> {
  const db = getFirestore()
  await db.collection('english_mistakes').add({
    uid,
    conversationId,
    ...data,
    createdAt: Timestamp.now(),
  })
}
