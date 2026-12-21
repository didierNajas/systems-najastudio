# Najas Systems Studio Landing Implementation Plan

> **For agentic workers:** REQUIRED SUB-SKILL: Use superpowers:subagent-driven-development or superpowers:executing-plans to implement this plan task-by-task. Steps use checkbox (`- [ ]`) syntax for tracking.

**Goal:** Build a responsive Spanish-language Najas Systems Studio landing page with a secure quote chat, served by the existing Express app.

**Architecture:** Add a static HTML/CSS/ESM frontend under `public/` and serve it with Express static middleware resolved relative to `src/server.js`. Keep `/api/health`, `/api/chat`, rate limiting, CORS, and redacted logging intact; the browser chat uses the existing JSON API.

**Tech Stack:** Node.js ESM, Express, HTML, CSS, browser JavaScript, Node test runner.

**Spec:** `docs/superpowers/specs/2026-12-17-najas-landing-design.md`

## Global Constraints

- Landing content is in Spanish and identifies Bogotá, Colombia, with in-person local and remote national and international service.
- Use `public/index.html`, `public/styles.css`, and `public/app.js`; add no frontend dependencies.
- Show the three requested base prices and timelines in COP, and the requested commercial terms, exclusions, payment methods, support period, and stack.
- Quote actions open the floating chat; it includes quick-question chips, sending status, message input, and a new-conversation action.
- Persist a `web-` session ID in `localStorage`, generated using `crypto.randomUUID()`.
- Send `{ sessionId, message }` to `POST /api/chat` as JSON; render user and server text only via `textContent`.
- Confirm saved leads only when `leadSaved === true`; never show `LEAD_DATA:` strings.
- Handle network errors, HTTP 400, and HTTP 429 in Spanish; disable sending while awaiting the server.
- Keep existing health/chat routes, rate limiting, CORS allowlist, and redacted log behavior unchanged.
- Do not read or modify `.env`.
- Add a discreet portfolio link in the footer using a replaceable `#portafolio` placeholder and an HTML comment.

## Review Focus

- User- or server-provided HTML must render as text, not execute; verify the implementation exclusively appends message text with `textContent`.
- A chat session with no stored ID must receive a `web-` UUID, and a new conversation must replace the session ID and clear the visible thread.
- HTTP 400/429 and network failures must show clear Spanish messages and restore the send control after a response or failure.
- A `leadSaved` value other than boolean `true` must not show the saved-request notice; no `LEAD_DATA:` content may be surfaced.
- At narrow viewport widths (minimum 360px), content and chat controls must remain usable without horizontal overflow.

---

### Task 1: Serve the static landing

**Files:**
- Modify: `src/server.js`

**Interfaces:**
- Produces: Express serves files from the `public/` directory, resolved from `import.meta.url`, without changing existing API middleware or route behavior.

- [ ] **Step 1: Add Express static middleware**

  Import or reuse the existing path utilities and register `express.static(path.join(__dirname, "..", "public"))` so `GET /` serves `public/index.html`. Keep API routes and existing middleware unchanged.

- [ ] **Step 2: Check server syntax**

  Run: `node --check src/server.js`
  Expected: exit code 0.

### Task 2: Create the landing markup and styles

**Files:**
- Create: `public/index.html`
- Create: `public/styles.css`

**Interfaces:**
- Produces: Semantic Spanish landing content and responsive styling consumed by `public/app.js`.

- [ ] **Step 1: Create semantic landing markup**

  Include brand and Java signature, Bogotá/local and remote coverage, hero CTAs, all three service price/timeline cards, commercial conditions and exclusions, stack, footer portfolio placeholder comment/link, and floating chat panel with quick-question chips, status area, message list, input, send, and new-conversation controls.

- [ ] **Step 2: Style the page and chat**

  Use CSS variables, accessible text/control contrast, a dark technical visual design, and responsive layouts from 360px upward. Use a monospace font only for the Java signature and prices.

### Task 3: Implement the browser chat

**Files:**
- Create: `public/app.js`

**Interfaces:**
- Consumes: DOM elements defined by `public/index.html`.
- Produces: ESM client behavior for opening the chat, session persistence/reset, quick questions, JSON API requests, safe message rendering, and localized status/error notices.

- [ ] **Step 1: Implement the session and chat controls**

  Reuse `localStorage` session IDs beginning with `web-`; create missing IDs using `crypto.randomUUID()`. Make quote CTAs and the floating button open the chat, connect quick-question chips and message submission, and let the new-conversation control generate a new session and clear the thread.

- [ ] **Step 2: Implement safe API interaction and status handling**

  Send `{ sessionId, message }` to `/api/chat` with JSON content type. Render every user/server message via `textContent`; disable send while waiting; display a sending indicator; handle network, HTTP 400, and HTTP 429 errors in Spanish. Show a discreet registered-request notice only for `leadSaved === true`, without rendering `LEAD_DATA:` strings.

- [ ] **Step 3: Check client syntax**

  Run: `node --check public/app.js`
  Expected: exit code 0.

### Task 4: Validate existing tests and HTTP behavior

**Files:**
- Test: existing `test/` suite
- Verify: static landing and API routes using a temporary local server process

**Interfaces:**
- Consumes: Tasks 1–3.
- Produces: Verified syntax, regression suite, and requested HTTP smoke-test results.

- [ ] **Step 1: Run the project test suite**

  Run: `npm test`
  Expected: all tests pass.

- [ ] **Step 2: Run the temporary HTTP smoke test**

  Start the server with temporary process environment values only (do not load or inspect `.env`), then verify `GET /` returns HTTP 200 with the landing HTML, `GET /api/health` returns HTTP 200 with `{"status":"ok"}`, and a FAQ request to `POST /api/chat` returns the FAQ JSON response. Stop the server process when checks finish.

- [ ] **Step 3: Report exact results**

  Summarize created/modified files and report the exact outcomes of both syntax checks, `npm test`, and all three HTTP checks.
