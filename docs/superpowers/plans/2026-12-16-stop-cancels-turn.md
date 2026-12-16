# Stop Cancels the Server-Side Turn Implementation Plan

> **For agentic workers:** REQUIRED SUB-SKILL: Use superpowers:subagent-driven-development (recommended) or superpowers:executing-plans to implement this plan task-by-task. Steps use checkbox (`- [ ]`) syntax for tracking.

**Goal:** Pressing Stop ends the backend turn within about a second in production, saving only the partial reply as `interrupted`, even though Cloud Run never shows the container a client disconnect.

**Architecture:** Add an explicit cancel request, `POST /api/conversations/:id/messages/:messageId/cancel`, which writes `cancelledReplyId` on the conversation doc. While a v2 turn streams, it watches its conversation doc with `onSnapshot`. When `cancelledReplyId` equals its reply id, it aborts the same signal the disconnect listener uses. The existing chain (AgentLoop → GeminiAdapter `abortSignal`, tools, later steps, suggestions, interrupted save) then runs unchanged. Firestore carries the cancel, so it works across Cloud Run instances.

**Tech Stack:** Express 4, firebase-admin Firestore, Vitest + supertest, React hook, Playwright with Firebase emulators.

**Spec:** /tmp/corgi-stop-cancel/ROOT-CAUSE.md (root cause and chosen fix). Task brief: Stop must cancel the backend turn in prod.

## Global Constraints

- No code comments. No lint/type suppressions.
- No UI change. No prod env/config change.
- A stopped turn saves the partial reply with `status: 'interrupted'` (unchanged semantics; stop.spec.ts).
- Disconnect-based abort (`res.on('close')`) stays.
- Red/green TDD: every behaviour change starts with a failing test.

## Review Focus

- Cancel for a conversation owned by another uid → 404, nothing written. Test in Task 2.
- Cancel arriving after the turn already finished → 204 and harmless: the stored `complete` reply is not changed. Test in Task 2.
- A cancel for an earlier reply id must not abort a later turn in the same conversation (stale `cancelledReplyId`). Test in Task 2.
- Watch subscription is always released, including when the turn throws. Test in Task 2 (unsubscribe called on error path).
- Cancel request failing on the client (network) must not break Stop's local behaviour. Test in Task 3 (rejected `cancelTurn` swallowed).

---

### Task 1: Firestore cancel primitives

**Files:**

- Modify: `backend/src/services/firestore.ts`
- Test: `backend/src/services/firestore.test.ts`

**Interfaces:**

- Produces: `requestTurnCancel(conversationId: string, replyId: string): Promise<void>`, which updates the conversation doc `{ cancelledReplyId: replyId }` (no `updatedAt` bump).
- Produces: `watchTurnCancel(conversationId: string, replyId: string, onCancel: () => void): () => void`. It subscribes with `onSnapshot` to the conversation doc, calls `onCancel` once when `cancelledReplyId === replyId`, and returns an unsubscribe function. Snapshot errors are logged and ignored.

- [ ] Write failing tests in the existing firestore.test.ts mock style: `requestTurnCancel` calls `update({ cancelledReplyId: 'r1' })` on `conversations/c1`; `watchTurnCancel` calls onCancel for a matching snapshot, not for `cancelledReplyId: 'other'` or a missing field, and the returned function unsubscribes.
- [ ] Run `npx vitest run src/services/firestore.test.ts`: expect FAIL (not exported).
- [ ] Implement both.
- [ ] Run again: PASS. Commit `feat(backend): Firestore turn-cancel marker and watcher`.

### Task 2: Cancel endpoint and turn wiring

**Files:**

- Modify: `backend/src/routes/conversations.ts`
- Test: `backend/src/routes/conversations.test.ts` (extend the firestore mock with `requestTurnCancel`, `watchTurnCancel`)

**Interfaces:**

- Consumes: Task 1 functions.
- Produces: route `POST /:id/messages/:messageId/cancel` → 204, or 404 `{ error: 'Conversation not found' }` when `getConversation(id, uid)` is null.
- In `streamAndPersist`, when `replyId` is set: the turn signal is `AbortSignal.any([disconnected, cancelled.signal])`, where `cancelled` is aborted by `watchTurnCancel(conversationId, replyId, …)`. Unsubscribe in `finally`.

- [ ] Failing tests:
  - `cancel returns 204 and records the cancel for the reply`: `requestTurnCancel` called with `('conv123', 'm1')`.
  - `cancel of another user's conversation is 404`: getConversation → null; `requestTurnCancel` not called.
  - `a cancel for this reply aborts the turn and stores the partial reply as interrupted, without the client disconnecting`. The mock `watchTurnCancel` captures `onCancel`. The AI yields 'Partial', then waits for its signal to abort. The test calls `onCancel()`. Expect: chatStream's signal aborted; `addAssistantMessage` with `status: 'interrupted'` and content 'Partial'; SSE ends with `message.end` `status: 'interrupted'`, `reason: 'cancelled'`; the unsubscribe mock called.
  - `watches the cancel marker with this turn's reply id`: `watchTurnCancel` called with `('conv123', 'm1', expect.any(Function))` for v2 and not called for v1.
  - `releases the cancel watch when the turn fails`: chatStream throws, unsubscribe still called.
- [ ] Run `npx vitest run src/routes/conversations.test.ts`: expect FAIL.
- [ ] Implement.
- [ ] Run all backend tests: PASS. Commit `feat(backend): explicit turn cancel endpoint`.

### Task 3: Frontend Stop sends the cancel

**Files:**

- Modify: `frontend/src/api.ts`, `frontend/src/hooks/useChatStream.ts`
- Test: `frontend/src/api.test.ts`, the useChatStream test (or ChatPage test that covers Stop)

**Interfaces:**

- Produces: `api.cancelTurn(conversationId: string, messageId: string): Promise<void>` → `POST /api/conversations/{id}/messages/{messageId}/cancel` via `request`.
- `useChatStream`: record `messageId` from `onMessageStart`. `stop()` still aborts the fetch, and if both ids are known calls `api.cancelTurn(conversationId, messageId).catch(() => {})`.

- [ ] Failing tests: api posts to the cancel URL with the auth header; Stop after `message.start` calls `cancelTurn('c1', 'm1')`; Stop with a rejecting `cancelTurn` still leaves the UI idle (no toast, no unhandled rejection).
- [ ] Run `npx vitest run`: FAIL. Implement. PASS. Commit `feat(frontend): Stop asks the backend to cancel the turn`.

### Task 4: e2e reproduces Cloud Run's front end

**Files:**

- Create: `e2e/frontdoor/serve.mjs`, a proxy on 8090 → backend on 8092. It streams responses through. When the client disconnects, it keeps the upstream request open and drains it, as Cloud Run's front end does.
- Modify: `e2e/playwright.config.ts` (backend webServer `env: { PORT: '8092' }`, port 8092; add frontdoor webServer on 8090)
- Modify: `e2e/fixtures/firestore.ts`, adding `assistantMessages(): Promise<Array<{ status?: string; content: string }>>` (emulator REST runQuery over collection group `messages`, `Authorization: Bearer owner`).
- Modify: `e2e/tests/stop.spec.ts`

- [ ] Add the proxy and config first, and the new assertion in stop.spec: within 3 s of Stop, `assistantMessages()` holds one `interrupted` message whose content has fewer than 10 "More." chunks. The `/slow` reply runs 10 s, so the old code fails both this and the existing reload check.
- [ ] Stash Tasks 2–3 code to confirm the spec FAILS behind the frontdoor. Restore it and confirm it PASSES.
- [ ] Full e2e green. Commit `test(e2e): Stop cancels the turn behind a Cloud Run-like front door`.

### Task 5: Verify and PR

- [ ] backend: `npm run lint && npx tsc --noEmit && npm test`; frontend: `npm run lint && npm run typecheck && npm test`; e2e: `npx playwright test`.
- [ ] Push `fix/stop-cancels-turn`, open PR "fix: Stop cancels the server-side turn". Do not merge.
