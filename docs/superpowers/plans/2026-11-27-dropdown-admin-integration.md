# Dropdown reader and Aclassstore admin integration

> Execute inline using superpowers:executing-plans; the user's request authorizes restoring dropdowns, multilingual images and admin integration.

Goal: replace the modal trial with a compact private reader supporting language-specific images, and mount the existing console inside Aclassstore admin authentication.

Architecture: keep bot state/media and Discord connection on the bot. Add a signed loopback bridge; Aclassstore validates admin sessions on every proxy request and serves the editor in a same-origin admin frame. Keep the original loopback login for recovery. No DB schema changes.

Constraints: no embeds; private language changes; avoid repeated private reply piles; preserve original media and snapshots; test channel stays private/test-only. Admin-only website page/API; secret never reaches client bundles or URLs. No broad deployment of unrelated local Aclassstore changes.

Decisions: use one private reader per user/publication while its interaction token is valid, in-place language/page changes and a close button. Reuse the latest private response from main dropdown clicks; on expiration open a fresh response. Show language images only on page one, hide empty file areas, use plain text and native image attachments. Old modal submit controls remain acknowledged until dismissed.

Tasks:
- [x] Reader module and regression tests: first response, reuse/edit, expiration, owner checks, pagination, per-language media, no modal.
- [x] Signed bridge middleware and HTTP tests: body-bound HMAC, timestamp/nonce, no replay, standalone isolation, same-origin frame policy.
- [x] Aclassstore admin page/proxy/nav: validateAdmin(['admin']) per request, requireAdminPage, origin/path/body limits, no credential forwarding.
- [x] Editor base paths and embedded layout; keep media URLs and editor workflow working.
- [ ] Review security and integration; run bot tests, Next route tests, isolated production build and browser QA.
- [ ] Back up both services; deploy bot files and a build of the current VPS website plus only this patch; verify public/auth access and private Discord image flow.

Progress: research complete. Local Aclassstore contains extensive undeployed work; VPS root is the release baseline. Follow its AGENTS.md and Next16 bundled docs. Inline native implementation; one scoped independent review before deployment.

Correction after VPS inspection: the live `.next` points to a release with newer source than the project root. The served release is the baseline; root source is not authoritative. Prepared release from `ClassA-Store-membership-tab-hide-20261125-cqns1grm`.

User refinement: match the actual website's UX/UI, including light/dark theme. Audit: white iframe canvas, system-font mismatch, repeated sidebar, inconsistent form/control size, and old-language image during async preview refresh. Direction: product = staff compose six hand-written language variants; character = familiar, readable, exact; world = existing Aclassstore admin; moments = actual message/image preview; signature = six language tabs with content status. Keep the website's existing colors, Inter/Noto Thai fonts and native form conventions. Use host tokens/font faces with theme observation; replace the second sidebar with a document toolbar, auto-size the frame, and update language images immediately.

Verification so far: 42/42 bot tests on Windows and VPS; route/proxy check on VPS; compiled Next with webpack and existing cached fonts; isolated and actual staged browser checks cover image upload/save/delete, six distinct image previews, session expiry and failed reconnect, admin-only access, exact host font/canvas in both themes and mobile width. Real Discord REST accepted native images + controls; test room permission checks and one-private-reader reuse passed. Bot deployed; website activation pending final visual refinement/build/review.
