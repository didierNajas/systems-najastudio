# UTM Attribution Implementation Plan

> **For agentic workers:** REQUIRED SUB-SKILL: Use superpowers:subagent-driven-development or superpowers:executing-plans to implement this plan task-by-task. Steps use checkbox (`- [ ]`) syntax for tracking.

**Goal:** Preserve UTM source, medium, and campaign values in the browser session and save them with valid leads.

**Architecture:** Read UTM query parameters in the chat client, persist them in `sessionStorage`, and include available values in chat requests. Validate the optional attribution object in the chat API and add its fields to the lead upsert only when lead extraction succeeds.

**Tech Stack:** Browser JavaScript, Node.js, Express, Zod, node:test.

**Spec:** User request in this session: connect UTM attribution end to end without breaking existing tests.

## Global Constraints

- Keep attribution optional so existing chat request bodies remain valid.
- Run `node --check src/server.js`, `node --check public/app.js`, and `npm test`.
- Preserve unrelated existing worktree changes.

## Review Focus

- Requests without UTM parameters must continue to omit attribution; cover in the chat client test.
- UTM values must remain available on a later page load in the same session; cover in the chat client test.
- Oversized attribution strings must fail request validation; cover in the server API test.
- Attribution is persisted only with a valid extracted lead; cover by asserting the leads upsert in the server API test.
- Invalid lead data must not trigger an upsert; retain and run existing lead extraction tests.

---

### Task 1: Persist attribution in the chat client

**Files:**
- Modify: `public/app.js`
- Test: `test/chat-client.test.js`

**Interfaces:**
- Chat request keeps `{ sessionId, message }` when attribution is absent and adds an `attribution` object when any stored UTM values exist.

- [x] Add tests for query-string capture, same-session persistence, and absent attribution.
- [x] Implement session storage and optional request-body attribution.
- [x] Run `node --test test/chat-client.test.js`.

### Task 2: Validate and persist attribution with leads

**Files:**
- Modify: `src/server.js`
- Modify: `supabase/schema.sql`
- Test: `test/server-api.test.js`

**Interfaces:**
- `POST /api/chat` accepts optional `attribution` with optional trimmed strings `utm_source`, `utm_medium`, and `utm_campaign` up to 100 characters.
- Valid extracted lead upserts include the supplied UTM columns; absent attribution remains supported.

- [x] Add API tests for optional attribution, successful lead persistence, and oversized-value rejection.
- [x] Validate attribution with Zod and pass values into the existing lead upsert.
- [x] Run the targeted server API test and the requested syntax checks and full test suite.
