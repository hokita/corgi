export const NAVIGATION_TIMEOUT_MS = 3_000

export interface NavigationDeps {
  fetch: (request: Request) => Promise<Response>
  shell: () => Promise<Response | undefined>
  timeoutMs: number
}

type NetworkOutcome = { kind: 'response'; response: Response } | { kind: 'failed' | 'slow' }

export async function navigateWithShellFallback(
  request: Request,
  { fetch, shell, timeoutMs }: NavigationDeps
): Promise<Response> {
  const network = fetch(request)
  let timer: ReturnType<typeof setTimeout> | undefined
  const slow = new Promise<NetworkOutcome>((resolve) => {
    timer = setTimeout(() => resolve({ kind: 'slow' }), timeoutMs)
  })
  const answered = network.then<NetworkOutcome, NetworkOutcome>(
    (response) => ({ kind: 'response', response }),
    () => ({ kind: 'failed' })
  )
  const outcome = await Promise.race([answered, slow])
  clearTimeout(timer)
  if (outcome.kind === 'response') return outcome.response

  const fallback = await shell()
  if (fallback) return fallback
  if (outcome.kind === 'failed') return Response.error()
  const late = await answered
  return late.kind === 'response' ? late.response : Response.error()
}
