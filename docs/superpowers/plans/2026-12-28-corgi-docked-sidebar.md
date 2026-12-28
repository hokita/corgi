# corgi Docked Sidebar, Document Thread Implementation Plan

> **For agentic workers:** REQUIRED SUB-SKILL: Use superpowers:executing-plans to implement this plan task-by-task. Steps use checkbox (`- [ ]`) syntax for tracking.

**Goal:** Ship the approved redesign "Docked sidebar, document thread" in 5 PRs: one accent and radius token set with a shared Button, a docked conversation sidebar from 1024px, a bubble-free 760px thread, single-border generative-UI cards, and a centred empty state with the output-mode picker behind a developer flag.

**Architecture:** Frontend-only (React 18, Tailwind v4). Tokens live in `frontend/src/index.css` `@theme`, so Tailwind generates `bg-accent`, `rounded-container` and the rest. Each task is one PR from a fresh worktree on `origin/main`, and it waits for the previous PR to merge. No backend, API, Firestore or route change.

**Tech Stack:** React 18, Vite, Tailwind v4, Font Awesome 7 solid, Vitest + Testing Library, Playwright e2e on Firebase emulators.

**Spec:** https://claude.ai/artifact/91WBMaLgWrpynakxBdV1mo (approved 2026-12-28). Mocks are in the page's `img/tobe-a-*.png`. UI-fix tasks it absorbs: `/tmp/ui-audit/corgi/redesign-task-mapping.md`.

## Global Constraints

- Accent `#0068d6` (5.31:1 on white), hover `#0056b3` (7.04:1). No `#0084ff`, `blue-600` or `blue-700` left in `frontend/src` after Task 1.
- Radius: containers 16px (`rounded-container`), controls 8px (`rounded-control`), pills and avatars `rounded-full`. No `rounded-[…]`, `rounded-xl`, `rounded-2xl` or `rounded-lg` after Task 1.
- Sidebar 272px, permanent from 1024px (`lg:`). Thread and composer column max 760px.
- Copy, exactly as in the mocks: placeholder "Message corgi". Empty heading "Start a conversation". Sidebar footer "Sign out".
- Keep every existing `data-testid` (`message-balloon-*`, `conversation-row-*`, `message-list`, `suggestion-chip-*`).
- Text contrast ≥ 4.5:1. Every interactive element shows `focus-visible`. Animations stop under `motion-reduce`.
- Per PR: unslop-ui (before/after screenshots at 1280×800 and 390×844, side by side; the app has no dark mode), unslop-code (no comments, no suppressions, no type escapes), a failing test first, and the PR description per documentation-principles. Run lint, typecheck, unit, knip, build and e2e (dev + sw) before opening.

## Review Focus

1. **Window resized across 1024px while the drawer is open.** It must not show both the drawer and the sidebar. Owner: Task 2, e2e `drawer closes when the window widens`.
2. **Auto-scroll after the bubble wrapper goes.** A streaming reply still follows the bottom, and scrolling up still stops following. Owner: Task 3, the existing `MessageList.scroll.test.tsx` stays green unchanged, plus e2e `follows a streaming reply in the 760px column`.
3. **A long conversation title in the header and the sidebar.** It wraps in the sidebar and truncates with a `title` attribute in the header, without pushing the menu button off-screen at 390px. Owner: Task 2, unit `header truncates a long title and exposes it in title`.
4. **A wide table or chart at 390px.** The card scrolls horizontally inside its single border, and the page doesn't scroll sideways. Owner: Task 4, e2e `table scrolls inside its card at 390px`.
5. **A broken avatar URL.** The footer shows the user icon and no broken image. Owner: Task 2, unit `falls back to the user icon when the photo fails to load`.

---

### Task 1: Tokens and Button

**Files:**
- Modify: `frontend/src/index.css` (add `@theme`)
- Create: `frontend/src/components/Button.tsx`, `frontend/src/components/Button.test.tsx`, `frontend/src/theme.test.ts`
- Modify (accent): `MessageList.tsx:24`, `MessageInput.tsx:80`, `SuggestionButtons.tsx`, `MorningBriefingButton.tsx`, `ClaudeCodeNewsButton.tsx`, `HistoryDrawer.tsx:85,111`, `MarkdownMessage.tsx:39`, `genui/ExternalLink.tsx:18`, `ui/ChartCard.tsx:225`, `ui/TableCard.tsx:62`, `ui/DiagramFrame.tsx:55`, `ui/FlashcardsCard.tsx:82,106,117`, `update/StaleChunkBoundary.tsx:37`, `OutputModePicker.tsx:69,73`, `genui/a2ui/views/{Button,Tabs,inputs}.tsx`, `genui/openui/theme.css:18-23,29`
- Modify (radius): every `rounded-xl|2xl|lg|[…]` hit in `frontend/src` (`rg -n 'rounded-(xl|2xl|lg|\[)' frontend/src`)
- Test updates: `MessageList.test.tsx:62`, `SuggestionButtons.test.tsx:35,52,53`

**Interfaces:**
- Produces: `@theme { --color-accent: #0068d6; --color-accent-hover: #0056b3; --color-accent-soft: #eff6ff; --radius-container: 1rem; --radius-control: 0.5rem }`, which gives Tailwind classes `bg-accent`, `text-accent`, `border-accent`, `outline-accent`, `bg-accent-hover`, `bg-accent-soft`, `rounded-container` and `rounded-control`.
- Produces: `export default function Button(props: ButtonProps)` with `type ButtonProps = ButtonHTMLAttributes<HTMLButtonElement> & { variant: 'primary' | 'secondary' | 'icon'; shape?: 'control' | 'round' }`. Variants:
  - primary: filled accent with white text.
  - secondary: white, `border-gray-300`, `text-gray-900`; disabled `text-gray-500`.
  - icon: transparent, `text-gray-900`.
  - All variants: `focus-visible:outline-2 outline-offset-2 outline-accent` and `motion-reduce:transition-none`.
  - `shape` defaults to `'control'`; `'round'` means `rounded-full`.
  - `type` defaults to `"button"`, and a caller's `className` is appended.

- [ ] **Step 1: Write the failing token contrast test** in `frontend/src/theme.test.ts`. Import `css from './index.css?raw'`, read `--color-accent` and `--color-accent-hover` with a regex, and use a local WCAG `contrast(a, b)` helper.
  ```ts
  it('accent passes 4.5:1 with white text', () => {
    expect(contrast(token('--color-accent'), '#ffffff')).toBeGreaterThanOrEqual(4.5)
  })
  it('accent hover passes 4.5:1 with white text', () => {
    expect(contrast(token('--color-accent-hover'), '#ffffff')).toBeGreaterThanOrEqual(4.5)
  })
  ```
- [ ] **Step 2: Run it.** `cd frontend && npx vitest run src/theme.test.ts`. Expected: FAIL (the token is not found).
- [ ] **Step 3: Write the failing Button tests** in `Button.test.tsx`:
  - `renders type="button" by default`: `expect(button).toHaveAttribute('type', 'button')`.
  - `primary uses the accent token`: className contains `bg-accent`.
  - `secondary disabled text stays readable`: className contains `disabled:text-gray-500`.
  - `round shape is fully rounded`: className contains `rounded-full` and not `rounded-control`.
  - `passes clicks and aria-label through`: `getByRole('button', { name: 'Send message' })`, and a click calls `onClick` once.
- [ ] **Step 4: Run it.** Expected: FAIL (module not found).
- [ ] **Step 5: Add the `@theme` block and `Button.tsx`** with the interface above. Then run both test files. Expected: PASS.
- [ ] **Step 6: Move the callers to Button.**
  - Send: `variant="primary" shape="round"`, `w-10 h-10`.
  - Stop: `variant="icon" shape="round"` with `bg-gray-900 text-white`.
  - Starters: `variant="secondary"`.
  - Suggestions: `secondary`, or `primary` when selected.
  - Drawer "+ New chat": `primary`, full width. Keep its label until Task 2 removes it.
  - Header menu and pen: `icon`.
  - Update `MessageList.test.tsx:62` and `SuggestionButtons.test.tsx` to expect `bg-accent` / `text-gray-900`. Run `npx vitest run`. Expected: all pass.
- [ ] **Step 7: Replace the remaining accent and radius values** from the Files list. openui `theme.css`:
  - `--openui-interactive-accent-default` and `--openui-border-accent` become `#0068d6`.
  - The hover becomes `#0056b3` and pressed `#004a99`.
  - Link and brand become `#0068d6`.
  
  Composer: `rounded-full`. Bubbles: `rounded-container`. Dialog, menu and picker: `rounded-container`. Controls: `rounded-control`.
  
  Verify: `rg -n "0084ff|0073e|0062cc|0066cc|blue-(600|700)|rounded-(xl|2xl|lg|\[)" frontend/src` returns nothing.
- [ ] **Step 8: Run all checks.** lint, typecheck, `npx vitest run`, knip, build, and the e2e dev and sw projects. Expected: all green. The e2e suite has no colour assertions (`rg -n "0084ff|rgb\(0, 132" e2e` is empty).
- [ ] **Step 9: Take before/after screenshots** of the empty chat, a conversation with suggestions and a chart (`/chart`), and the drawer, at desktop and phone. Measure contrast for the user bubble, send button, suggestion chips and links (before #0084ff 3.66:1, after #0068d6 5.31:1). Commit with this plan, then open the PR.

### Task 2: App shell

**Files:**
- Create: `frontend/src/components/ConversationList.tsx` (moved out of `HistoryDrawer.tsx`: rows, `HistoryListState`, delete confirm and focus return), `frontend/src/conversationGroups.ts` + test, `Sidebar.tsx`, `SidebarFooter.tsx`, `Avatar.tsx`, `ChatHeader.tsx`, and their `*.test.tsx`
- Modify: `HistoryDrawer.tsx` (dialog shell around `ConversationList` + `SidebarFooter`, below `lg`), `pages/ChatPage.tsx` (layout `flex h-dvh`: `Sidebar` + main column)
- Delete: `UserMenu.tsx`, `UserMenu.test.tsx` (Sign out and the build id move to `SidebarFooter`)
- Test: `pages/ChatPage.test.tsx`, `e2e/tests/history.spec.ts`, `e2e/tests/login.spec.ts`

**Interfaces:**
- Consumes: `Button` from Task 1, `useConversationList()` → `{ conversations, status, retry }`.
- Produces:
  - `ConversationList({ conversations, status, onRetry, activeId, onSelect, onDelete })`.
  - `Sidebar({ ...ConversationListProps, user: User, onNewChat })`, rendered as `<nav aria-label="Conversations" className="hidden lg:flex w-[272px]">`.
  - `HistoryDrawer` gets `role="dialog" aria-label="Conversations"` and the `lg:hidden` class.
  - `Avatar({ user })`: the photo, or the `faCircleUser` icon when `photoURL` is null or the `<img>` fires `onError`.
  - `ChatHeader({ title, onOpenMenu, onNewChat, busy, children })`: menu and pen are `lg:hidden`; the title is `truncate` with a `title` attribute.
  - The header title is the active conversation's title, or empty for a new chat.
  - `groupByDay(conversations: Conversation[], now: Date): { label: 'Today' | 'Previous 7 days' | 'Older'; items: Conversation[] }[]` groups by `updatedAt` in local time and omits empty groups. Rows show only the title under these headings (as in the mocks), which replaces the per-row relative time.

- [ ] **Step 1: Write the failing unit tests:**
  - `Avatar.test.tsx`: `shows the user icon when there is no photo`; `falls back to the user icon when the photo fails to load` (`fireEvent.error(img)`, then the img is gone and `getByTestId('avatar-fallback')` is present).
  - `ChatHeader.test.tsx`: `header truncates a long title and exposes it in title`.
  - `conversationGroups.test.ts`: `puts today's, this week's and older conversations under their headings`; `omits empty groups`; `counts a conversation from yesterday 23:59 local time as Previous 7 days`.
  - `Sidebar.test.tsx`: `lists conversations and selects one`; `New chat calls onNewChat` (pen button, `aria-label="New chat"`); `Sign out signs out`.
  - `ChatPage.test.tsx`: the three history-state tests from #125 now query `within(getByRole('navigation', { name: 'Conversations' }))`.

  Run them. Expected: FAIL.
- [ ] **Step 2: Extract `ConversationList`** from `HistoryDrawer` without changing its behaviour. Run `HistoryDrawer.test.tsx`. Expected: PASS unchanged.
- [ ] **Step 3: Build `Avatar`, `SidebarFooter`, `Sidebar` and `ChatHeader`** and wire them in `ChatPage`. Selected row: `bg-gray-100 font-semibold` (from the mock). The delete button shows on the selected row and on row focus or hover; it stays reachable by keyboard. Run the unit tests. Expected: PASS.
- [ ] **Step 4: Update the e2e specs:**
  - history.spec (1280 viewport): use the sidebar instead of "Toggle menu". The pen button `New chat` replaces `'+ New chat'`.
  - Add a 390px test: `opens the drawer, selects a conversation, and the drawer closes`.
  - Add `drawer closes when the window widens`: open at 390, `setViewportSize(1280)`, expect the dialog hidden and the nav visible.
  - Run the e2e dev project. Expected: PASS.
- [ ] **Step 5: Run all checks, take screenshots** (empty chat, conversation, drawer; desktop + phone), and open the PR.

### Task 3: Thread

**Files:**
- Modify: `MessageList.tsx` (inner column `mx-auto w-full max-w-[760px]`; drop `BALLOON_ASSISTANT` styling but keep the `message-balloon-assistant` testid; user bubble `bg-gray-100 text-gray-900 rounded-container`; Copy always visible `text-gray-500`, `motion-reduce:transition-none`), `AssistantParts.tsx:23-24` (`BALLOON` loses bg, padding and radius), `MessageInput.tsx` (same 760px column; `focus-visible:outline-2 outline-accent` on the textarea, which replaces `outline-none`; placeholder "Message corgi"), `NotSentNotice` alignment
- Keep unchanged: `useBottomFollow.ts`. The `listRef` scroll container stays the outer full-width element, so scrollbar drag (`e.target === e.currentTarget`) still works.
- Test: `MessageList.test.tsx`, `AssistantParts.test.tsx` (the w-full assertions at 175-176 and 486-592), `e2e/tests/{bubble,chat,stop}.spec.ts`, all specs that use `getByPlaceholder('Message...')`

**Interfaces:**
- Consumes: tokens from Task 1.
- Produces: no new exports.

- [ ] **Step 1: Write the failing tests:**
  - e2e chat.spec `composer shows a focus ring on keyboard focus`: Tab to the textarea, then `toHaveCSS('outline-style', 'solid')`.
  - `Copy is visible without hover`: `toHaveCSS('opacity', '1')` at 1280.
  - `follows a streaming reply in the 760px column`: `/think` stub, then the list's scrollTop + clientHeight ≥ scrollHeight − 40 while streaming.
  - Unit `assistant replies have no bubble background`: `message-balloon-assistant` className has no `bg-gray-200`.

  Run them. Expected: FAIL.
- [ ] **Step 2: Make the markup changes listed above,** and replace `getByPlaceholder('Message...')` with `'Message corgi'` across e2e and unit tests. Run the unit tests, then e2e dev + sw. Expected: PASS, and `MessageList.scroll.test.tsx` passes without edits.
- [ ] **Step 3: Run all checks, take screenshots** from `/chart`, `/table` and `/think` (desktop + phone), and open the PR.

### Task 4: Generative-UI cards

**Files:**
- Modify: `ui/ChartCard.tsx` (draw in screen pixels: the viewBox is the measured card width (ResizeObserver), height `clamp(width × 0.45, 200, 320)`, ticks at a fixed 12px, left margin from the longest value label, and the interim 540px cap from step 3 removed. **Deviation from the design page:** the page and the first version of this plan said ticks `fontSize="9"` → `"12"`, but the chart scaled a 320×200 viewBox to the card, so 12 viewBox units rendered at about 28px in the 760px column; series colours from `ui/chartStyle.ts`: first series accent `#0068d6`, second `#52525b` dashed), `ui/TableCard.tsx`, `ui/DiagramFrame.tsx`, `ui/FlashcardsCard.tsx` (no inner border on the card face, `bg-gray-50` only), `genui/openui/OpenUiProgram.tsx`, `genui/a2ui/A2uiSurfaceView.tsx`, `genui/a2ui/views/Layout.tsx:78` (no border or shadow inside a surface)
- Test: `ui/*Card.test.tsx`, `e2e/tests/{charts,tables,diagrams,flashcards,sequences}.spec.ts`

**Interfaces:**
- Consumes: `rounded-container`, `accent` from Task 1. The 760px column comes from Task 3.

- [ ] **Step 1: Write the failing tests:**
  - Unit `FlashcardsCard has a single border`: the card face has `bg-gray-50` and no `border` (the Again button keeps its own control border, so a count of `.border` elements cannot be 1).
  - `chart ticks use 12px`: every tick `text` has `font-size` 12, the viewBox width equals the measured width, and e2e measures 12px rendered text at 1280 and 390.
  - e2e `table scrolls inside its card at 390px`: `document.documentElement.scrollWidth <= 390` and the card's `scrollWidth > clientWidth`.

  Run them. Expected: FAIL.
- [ ] **Step 2: Apply the card changes.** Run the unit tests and the e2e specs listed above. Expected: PASS.
- [ ] **Step 3: Run all checks, take screenshots** from `/chart`, `/table`, `/diagram`, `/flashcards` and `/quiz` (desktop + phone), and open the PR.

### Task 5: Empty state and modes

**Changed 2026-12-28 (user decision, option C):** no new flag and no `devFlags.ts`. Production enables output modes (`VITE_GENUI_OUTPUT_MODES=openui,a2ui` in `.github/workflows/frontend.yml`), so a picker flag set only in the e2e env would have removed the picker from the deployed app. The picker keeps showing whenever `VITE_GENUI_OUTPUT_MODES` lists more than one mode, as before. Step 5 does the empty state and the picker/badge type and icon fixes only. `EmptyChat.tsx` exports `EmptyChatHeading` and `EmptyChatStarters` instead of taking the composer as a prop, so the composer keeps its place in ChatPage and is not remounted when the first message is sent.

**Files:**
- Create: `frontend/src/components/EmptyChat.tsx` + test, `frontend/src/devFlags.ts` + test
- Modify: `pages/ChatPage.tsx` (empty state renders `EmptyChat` with the composer centred under an `h1` "Start a conversation" and the starters below; the picker renders only when `outputModePickerEnabled()`), `OutputModePicker.tsx` (text sizes `text-xs`/`text-sm` replace 10/11/13px; `faChevronDown` replaces "▾"), `ModeBadge.tsx:9` (`text-xs`)
- Test: `e2e/tests/output-modes.spec.ts` (sets the flag through the e2e dev env), `login.spec.ts`, `history.spec.ts` (heading role)

**Interfaces:**
- Produces: `export function outputModePickerEnabled(value: string | undefined = import.meta.env.VITE_OUTPUT_MODE_PICKER): boolean` returns `value === 'true'`, the same shape as `openuiFlag.ts`.
- Produces: `EmptyChat({ composer: ReactNode, onStarter: (text: string) => void, disabled: boolean })`.

- [ ] **Step 1: Write the failing tests:**
  - `devFlags.test.ts`: `'true'` → true; `undefined` and `'1'` → false.
  - `ChatPage.test.tsx` `hides the output-mode picker without the flag`.
  - `EmptyChat.test.tsx` `shows the heading, the composer and both starters`: `getByRole('heading', { name: 'Start a conversation' })`.
  - Run them. Expected: FAIL.
- [ ] **Step 2: Implement the flag and `EmptyChat`.** Set `VITE_OUTPUT_MODE_PICKER=true` where the e2e dev server gets its env, so output-modes.spec keeps running. Run the unit tests and e2e. Expected: PASS.
- [ ] **Step 3: Run all checks, take screenshots** of the empty chat (desktop + phone), and open the PR.

## After the redesign

UI-fix task 9 (the ⚠️ emoji in backend notices becomes an icon rendered by `AssistantParts.tsx`) runs as its own PR after Task 5. See `/tmp/ui-audit/corgi/redesign-task-mapping.md`.
