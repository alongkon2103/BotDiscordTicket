# Multilingual Console Implementation Plan

> **For agentic workers:** REQUIRED SUB-SKILL: Use superpowers:executing-plans to implement this plan task-by-task. Steps use checkbox syntax for tracking.

**Goal:** Publish manually authored multilingual plain Discord messages from a secure web console.
**Architecture:** Separate loopback Express console in the existing bot process, an atomic content store, durable publication snapshots and interaction routes. Browser editor compiles to static assets; Windows SSH launcher accesses the Linux service.
**Tech Stack:** Node 22, discord.js 14, Express 5, Tiptap Markdown editor, Vite, node:test.
**Spec:** docs/superpowers/specs/2026-11-25-multilingual-messages-design.md (approved 2026-11-25).

## Global Constraints
- TH / EN / JP / CN / KR / VN, manually supplied; TH default.
- Ordinary Discord messages, no embeds; selections visible only to the selecting reader.
- Console bound to 127.0.0.1:3710 with password/session and CSRF; preserve Ticket/API behavior.
- Dev Team 747088776303476776, Admin 1509994500431417466; test-channel-only rollout until explicit production activation.
- Preserve pre-existing dirty ticket fixes; work on codex/multilingual-console.

## Review Focus
- Markdown split boundaries (Unicode, fenced code, links, long paragraphs): model tests and exact preview.
- Expired/stale ephemeral controls: immutable snapshots, routing tests.
- Interrupted publication writes: persisted operation/progress, retry and ambiguous-send tests.
- Cross-origin unauthenticated requests/uploads: HTTP security tests.
- Server administrator visibility and channel allowlists: live effective-permission checks.

### Task 1: Content model and durable store
Files: lib/multilingual/{model,store}.js; test/multilingual-model.test.js and multilingual-store.test.js.
Interfaces: validateDocument(input), splitContent(text, limit=2000), createStore(file) with read()/mutate(fn).
- [ ] Write/run failing tests for language order, partial variants, emoji, Unicode/fences and queued concurrent persistence.
- [ ] Implement validated six-language documents and serialized atomic store with immutable snapshot/publication containers.
- [ ] Run tests; record completion.

### Task 2: Discord publishing and private interaction routing
Files: lib/multilingual/{service,discord}.js; test/multilingual-service.test.js.
Interfaces: createService({store,client,guildId,mediaDir}) with saveDocument, publish, retry, metadata, handleInteraction.
- [ ] Write/run failing tests for normal content-only payloads, ephemeral select/page controls, failed resumable grouped updates, draft isolation and restart continuity.
- [ ] Implement per-publication operations, stable snapshots/nonces, explicit publishing/update, permission-checked channel allowlist and test-channel setup.
- [ ] Verify with mocked Discord boundaries; record completion.

### Task 3: Authenticated console HTTP and media
Files: lib/multilingual/{console,media}.js; test/multilingual-console.test.js; .env.example; package.json/lock.
Interfaces: createConsole({service,passwordHash,sessionSecret,mediaDir,distDir}) returns Express app; startConsole binds loopback.
- [ ] Write/run failing HTTP tests for login, CSRF, origins, media validation, unauthenticated calls and channel restrictions.
- [ ] Implement session login, scrypt password hashes, throttling, CSRF, scoped APIs, media storage and safe errors without secret/body logging.
- [ ] Install necessary dependencies, run tests; record completion.

### Task 4: Browser editor and console workflows
Files: console/{index.html,src/main.js,src/style.css,package.json}; scripts/build-console.js as needed.
Consumes the /api session, bootstrap, documents, media, preview, publications and settings contract from Task 3.
- [ ] Implement rich editor/source mode, language tabs/order/default, custom emoji picker, exact server chunk preview, files, draft list/search/duplicate/delete and publication/update/retry controls.
- [ ] Add pure serialization tests where needed; build and browser-test save/reload, long source content, login, preview and responsive layout.
- [ ] Record completion.

### Task 5: Runtime, tunnel, deployment and live checks
Files: index.js (separate listener and interaction route); scripts/{setup-multilingual,console-tunnel.ps1}; docs/multilingual-console.md; .gitignore.
- [ ] Verify integration without changing existing API middleware or ticket routes; all original tests pass.
- [ ] Provision private test channel, scoped settings and hashed console credentials; preserve secrets in ignored files and back up VPS state/code.
- [ ] Deploy compiled assets/runtime to Linux, run tests and restart only botdiscord; verify authenticated HTTP, Discord-ready and channel visibility.
- [ ] Configure/reuse a dedicated Windows tunnel, verify local URL and browser workflows; publish six manually authored test variants only in the hidden channel.
- [ ] Obtain one fresh whole-change review, address substantive findings, and run focused final checks. Document that actual user ephemeral rendering requires a real Discord click.

## Execution ledger

Ruling: user authorized immediate execution after approving design; execute inline without another planning confirmation. Existing dirty ticket fixes stay in place, new branch protects main.
Pre-flight: Tasks 1→2→3→4 use the exact service/store interfaces above; Task 5 supplies one existing Discord client, with a separate console HTTP listener.
Baseline: original 17 tests pass before feature work.
