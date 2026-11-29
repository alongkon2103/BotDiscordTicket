# Discord mention authoring and notification fix

User request: roles, members, channels, @everyone and @here should work like Discord. Current authoring stores literal @names without an ID; rich tokens render raw IDs; preview has no mention resolver; publish notification checkbox defaults off.

Keep manually authored translations and the current admin theme. Add @/# autocomplete plus a toolbar picker in rich text and Markdown. Resolve selections to Discord syntax (<@&role>, <@user>, <#channel>), preserve tokens in Markdown round trips, and display resolved names in editor/preview. Add an admin-only searchable mention directory, using the existing guild client and bounded member REST lookups. Default the existing notification checkbox on when a new primary message contains actual mentions; explain Discord's normal edit/permission rules. Private translations stay silent.

No schema changes; no automatic role permission escalation; no mass-ping test. Retain test-channel-only publishing configuration and current content. Validate parsing, token boundaries, lookup authorization, rich/Markdown editing, stale-search races, and actual Discord mention metadata using only bot-directed test mentions. Check current Git/served versions, push both repos, fetch/build on VPS, back up and verify exact deployed versions.

- [x] Regression tests and shared mention helpers.
- [x] Guild role/member/channel directory and authenticated proxy.
- [x] Picker, @/# autocomplete, resolved token rendering, publish UX.
- [ ] Browser/Discord/API checks and scoped review.
- [ ] Git-first deployment and live verification.

Usage: type `@` and choose a role/member, or use **@ แท็ก**. Type `#` to choose a channel. A pasted numeric member ID is searchable. Plain `@RoleName` text must be replaced by choosing the actual role. New publications containing real notifying mentions select the existing notification checkbox by default; authors can turn it off. Updates explain Discord's edit notification behavior. No permission escalation is performed.

Local verification: 54 unit/integration tests, browser coverage of rich/Markdown round trips, role/member/channel/broadcast selection, numeric IDs, code/email exclusion, insertion next to existing atoms, IME composition, notification defaults, bounded name hydration with stale response guards, and responsive layout. Existing embedded session/image tests also pass. Scoped review findings were reproduced and fixed before release.
