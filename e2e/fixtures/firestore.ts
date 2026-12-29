const FIRESTORE_EMULATOR_URL = 'http://localhost:8081'
const PROJECT_ID = 'demo-corgi-e2e'

export async function clearFirestore() {
  await fetch(
    `${FIRESTORE_EMULATOR_URL}/emulator/v1/projects/${PROJECT_ID}/databases/(default)/documents`,
    { method: 'DELETE' }
  )
}

export interface StoredAssistantMessage {
  status?: string
  content: string
}

interface FirestoreValue {
  stringValue?: string
}

export async function assistantMessages(): Promise<StoredAssistantMessage[]> {
  const res = await fetch(
    `${FIRESTORE_EMULATOR_URL}/v1/projects/${PROJECT_ID}/databases/(default)/documents:runQuery`,
    {
      method: 'POST',
      headers: { Authorization: 'Bearer owner', 'Content-Type': 'application/json' },
      body: JSON.stringify({
        structuredQuery: {
          from: [{ collectionId: 'messages', allDescendants: true }],
          where: {
            fieldFilter: {
              field: { fieldPath: 'role' },
              op: 'EQUAL',
              value: { stringValue: 'assistant' },
            },
          },
        },
      }),
    }
  )
  const rows = (await res.json()) as Array<{
    document?: { fields: Record<string, FirestoreValue> }
  }>
  return rows.flatMap(({ document }) =>
    document
      ? [
          {
            status: document.fields.status?.stringValue,
            content: document.fields.content?.stringValue ?? '',
          },
        ]
      : []
  )
}

export async function englishMistakeCount(): Promise<number> {
  return (await documentNames('english_mistakes', false)).length
}

async function documentNames(collectionId: string, allDescendants: boolean): Promise<string[]> {
  const res = await fetch(
    `${FIRESTORE_EMULATOR_URL}/v1/projects/${PROJECT_ID}/databases/(default)/documents:runQuery`,
    {
      method: 'POST',
      headers: { Authorization: 'Bearer owner', 'Content-Type': 'application/json' },
      body: JSON.stringify({ structuredQuery: { from: [{ collectionId, allDescendants }] } }),
    }
  )
  const rows = (await res.json()) as Array<{ document?: { name: string } }>
  return rows.flatMap(({ document }) => (document ? [document.name] : []))
}

export async function removeStoredOutputModes(): Promise<number> {
  const names = [
    ...(await documentNames('conversations', false)),
    ...(await documentNames('messages', true)),
  ]
  for (const name of names) {
    const res = await fetch(
      `${FIRESTORE_EMULATOR_URL}/v1/${name}?updateMask.fieldPaths=outputMode`,
      {
        method: 'PATCH',
        headers: { Authorization: 'Bearer owner', 'Content-Type': 'application/json' },
        body: JSON.stringify({ fields: {} }),
      }
    )
    if (!res.ok) throw new Error(`removing outputMode failed: ${res.status}`)
  }
  return names.length
}
