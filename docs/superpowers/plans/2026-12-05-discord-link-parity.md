# Discord URL rendering parity

Goal: keep URL links identical in the editor, preview, public announcements and private translations. Tiptap currently serializes a URL autolink as `[URL](URL)`; the reported Discord message renders that literally.

Use the existing Marked lexer in one shared formatter to replace only links whose label equals their HTTP(S) destination with Discord angle autolinks. This preserves the destination when text is adjacent and keeps long URLs indivisible when splitting. Preserve named links, fenced examples (including quote/list containers), escaping, mentions, whitespace and attachments. Call it from editor serialization, document validation and the existing shared splitContent path (preview, publisher and reader). No website source/dependency changes are needed; the current website proxies the bot's console assets.

- [x] Reproduce with regression and browser checks, then implement the shared fix.
- [x] Test public/private paths, existing link repair, round trips and current features; scoped code review.
- [ ] Push bot release to Git, fetch/build the exact commit on VPS, back up and verify deployment. Keep current website e38cd4b and its serving source intact.
- [ ] Back up and edit only affected existing bot messages in place with allowed_mentions.parse empty; preserve message IDs, wording, attachments and components. Keep immutable snapshots and drafts intact; old translations normalize when read. Skip deleted posts and report them without recreating them.

The repair CLI refuses --apply unless PM2 botdiscord is stopped, avoiding concurrent console publishing. Backups are written before each PATCH; the post's content, attachment IDs and dropdown components are verified afterward. Local regression covers adjacent links, long and uppercase URL schemes, nested fenced examples, six language editor round trips, silent edits, race detection and backup failures.
