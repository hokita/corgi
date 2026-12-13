# Sanitize Markdown Message HTML Implementation Plan

> **For agentic workers:** REQUIRED SUB-SKILL: Use superpowers:executing-plans to implement this plan task-by-task. Steps use checkbox (`- [ ]`) syntax for tracking.

**Goal:** Raw HTML from model output is sanitized before it reaches the DOM, without changing how normal Markdown replies look.

**Architecture:** Add `rehype-sanitize` (default schema) right after `rehype-raw` in the only Markdown sink, `MarkdownMessage`. The existing `components` map still styles the sanitized tree, so links keep `target`/`rel` and code blocks keep their look.

**Tech Stack:** React 18, react-markdown 10, remark-gfm 4, rehype-raw 7, rehype-sanitize 6.0.0, Vitest + Testing Library.

**Spec:** the Design section below (small change; no separate spec doc).

## Global Constraints

- Only one new runtime dependency: `rehype-sanitize@^6.0.0` in `frontend/package.json`.
- Schema is `defaultSchema` with no additions: no `style`, no `class`, no event handlers, no `javascript:` URLs, no `iframe`/`form`/`script`.
- No code comments, no lint/type suppressions, no global installs.
- Public repo: test names and commit/PR text say "raw HTML from model output is sanitized"; test inputs are the minimum needed to fail before the fix.

## Design

### Findings (origin/main @ 497f32f)

- **One sink.** `frontend/src/components/MarkdownMessage.tsx` renders assistant messages (from `MessageList.tsx:57`) with `ReactMarkdown`, `remarkPlugins=[remarkGfm]`, `rehypePlugins=[rehypeRaw]`, no sanitizer. `rehype-raw` was added in cdcfbc7 so `<br>` from the model renders inside table cells.
- **No other HTML sinks.** No `dangerouslySetInnerHTML`, `innerHTML`, iframes, generative UI, syntax highlighter, Mermaid or KaTeX. User messages, suggestion chips, history titles and the thinking step render as plain React text.
- **No CSP.** `firebase.json` sets no headers; `frontend/index.html` has no CSP meta.
- **What survives today (verified in a jsdom probe):** `<iframe srcdoc>` (runs same-origin), `<script>` elements (inert when inserted by React, but present), `style` attributes (page overlays), `<form>`/`<input>` (fake prompts). Two things are already dropped by side effects, not by design: string `on*` handlers (React ignores them) and `javascript:` hrefs (react-markdown's `urlTransform`).
- **Markdown the app relies on:** headings, bold/italic, ordered/unordered lists, GFM tables, fenced code (rendered by a custom `pre` that ignores `language-*` classes), inline code, blockquotes, links (`[t](url)` incl. Hacker News / Anthropic briefing prompts), `hr`, and `<br>` inside table cells. No prompt asks for `<details>`, `<kbd>`, `class` or `style`.
- **Existing tests:** `MarkdownMessage.test.tsx` (plain text, bold, inline code, code block, list), `MessageList.test.tsx`, and Playwright `e2e/tests/chat.spec.ts` (stub reply text only).

### Approaches

1. **`rehype-sanitize` after `rehype-raw` (chosen).** Standard unified plugin, the fix react-markdown's own docs recommend; keeps `<br>` and other safe HTML.
2. Drop `rehype-raw`. Safest, but `<br>` in tables shows as literal text again (the bug cdcfbc7 fixed).
3. `skipHtml` / `allowedElements` on ReactMarkdown. Filters elements but not attributes, so `style` and similar still pass.

### Pipeline

`remark-gfm` -> (mdast->hast) -> `rehype-raw` -> `rehype-sanitize` -> react-markdown `urlTransform` -> `components`. Sanitize must run after `rehype-raw` (before it, raw HTML is still an opaque `raw` node). No highlighter exists, so nothing runs after it.

### Schema: `defaultSchema`, no additions

Relevant allowances it already has, and why they are fine here:

| Allowance | Why it is kept |
|---|---|
| `br`, `p`, `strong`, `em`, `del`, headings, lists, `table`/`thead`/`tbody`/`tr`/`th`/`td`, `pre`, `code`, `blockquote`, `hr` | everything Markdown/GFM produces; `br` is why `rehype-raw` exists |
| `details`, `summary`, `kbd`, `sub`, `sup` | inert formatting; GFM footnotes use `sup` |
| `a[href]` with `http`, `https`, `mailto`, `xmpp`, `irc`, `ircs` or relative/`#` | briefing links |
| `code[className=language-*]` | GFM output; our `pre` override ignores it anyway, so no extra `className` allowance is needed |
| `input[type=checkbox][disabled]` | GFM task lists; any other raw `<input>` is forced to a disabled checkbox |
| `img[src]` (http/https) | Markdown images (see Out of scope) |
| `id`/`name` clobber prefix `user-content-` | DOM clobbering protection |

Removed: `script` (with contents), `style` attribute, `class` on raw HTML, `on*` attributes, `iframe`, `form`, `object`, `embed`, `meta`, `base`, non-allowed URL schemes. Unknown elements are unwrapped (their text stays).

### Links

`target="_blank"` and `rel="noreferrer"` come from the `a` component, which runs after sanitizing, so they are unchanged. `noreferrer` implies `noopener`.

### What visibly changes

Normal replies: nothing (headings, lists, table with `<br>`, code block, link, `kbd`, `sub`/`sup`, `details` are identical). Raw HTML elements lose their styling/interactivity: a styled `div` shows as plain text, `form` controls disappear (an `input` becomes a disabled checkbox), embedded frames disappear.

| As-is | To-be |
|---|---|
| ![before](images/2026-12-13-sanitize-markdown-before.png) | ![after](images/2026-12-13-sanitize-markdown-after.png) |

Captured from a throwaway local preview page rendering `MessageList` with one sample assistant reply (not committed).

### Out of scope (follow-ups to raise, not in this PR)

- Markdown images load arbitrary `https` URLs: a known LLM data-exfiltration channel via prompt injection. Separate decision (drop `img` or proxy).
- No CSP on Firebase Hosting; a header in `firebase.json` would be defense in depth.
- Footnote back-links already open in a new tab (pre-existing, unchanged).

## Review Focus

- A table cell with `<br>` must still break lines (the reason `rehype-raw` exists) - pinned in Task 1.
- A Markdown link to `https://` must keep `href`, `target="_blank"`, `rel="noreferrer"` - pinned in Task 1.
- A fenced code block with a language tag must keep the dark `pre` styling and the code text - pinned in Task 1.
- `<details>`/`<kbd>` from the model still render - pinned in Task 1.
- The Playwright stub reply still renders as text (existing `chat.spec.ts`, CI).

---

### Task 1: Sanitize raw HTML in MarkdownMessage

**Files:**
- Modify: `frontend/src/components/MarkdownMessage.tsx` (imports, `rehypePlugins`)
- Modify: `frontend/package.json`, `frontend/package-lock.json`
- Test: `frontend/src/components/MarkdownMessage.test.tsx`

**Interfaces:**
- Consumes: nothing new.
- Produces: `MarkdownMessage({ content }: { content: string })` unchanged.

- [ ] **Step 1: Write the failing test** in `MarkdownMessage.test.tsx`, `describe('raw HTML from model output is sanitized')`:
  - `it('removes elements outside the allowlist')`: content with a raw `iframe`, `script`, `form` + `input[type=text]`; assert `container.querySelector('iframe, script, form, input[type=text]')` is `null` and surrounding text is still present.
  - `it('removes style and class attributes from raw HTML')`: raw `div` with `style` and `class`; assert `container.querySelector('[style]')` is `null` and the `div` has no `class`.
  - `it('removes event handler attributes')`: raw `img` with an `on*` attribute; assert no element has any attribute starting with `on`.
  - `it('removes javascript: links')`: Markdown link and raw `a` with a `javascript:` href; assert no `a[href^="javascript"]`.
  (The last two already pass via React/urlTransform; they pin the behavior once the sanitizer owns it.)

- [ ] **Step 2: Run and see red**
  Run: `cd frontend && npx vitest run src/components/MarkdownMessage.test.tsx`
  Expected: the first two tests FAIL (iframe/script/form/style present).

- [ ] **Step 3: Add regression tests for existing Markdown** in a `describe('still renders model Markdown')`:
  - headings `#`/`##` -> `H1`/`H2` with existing classes;
  - GFM table with `<br>` in a cell -> `table` present, cell contains a `br`;
  - fenced ```` ```ts ```` block -> `pre` has `bg-gray-900`, code text present;
  - `[t](https://example.com)` -> `href="https://example.com"`, `target="_blank"`, `rel="noreferrer"`;
  - `<details><summary>s</summary>b</details>` and `<kbd>k</kbd>` -> `details`, `summary`, `kbd` present.
  These pass before and after the fix.

- [ ] **Step 4: Implement**
  `npm install rehype-sanitize@^6.0.0` in `frontend/`; import `rehypeSanitize from 'rehype-sanitize'`; set `rehypePlugins={[rehypeRaw, rehypeSanitize]}`.

- [ ] **Step 5: Run and see green**
  Run: `cd frontend && npx vitest run`
  Expected: all tests PASS.

- [ ] **Step 6: All checks**
  Run in `frontend/`: `npm run lint && npm run format:check && npx tsc --noEmit && npm test && npm run build`
  Expected: all exit 0. Playwright needs the Firebase emulators (Java): leave to CI unless it runs locally without Java.

- [ ] **Step 7: Commit**
  ```bash
  git add frontend/package.json frontend/package-lock.json frontend/src/components/MarkdownMessage.tsx frontend/src/components/MarkdownMessage.test.tsx
  git commit -m "fix: sanitize raw HTML in rendered model output"
  ```

### Task 2: PR

- [ ] Push `fix/sanitize-markdown`, open a short English PR to `main` with `gh pr create` (summary, what visibly changes, test plan, out-of-scope follow-ups; body ends with the Claude Code line). Do not merge or comment.
