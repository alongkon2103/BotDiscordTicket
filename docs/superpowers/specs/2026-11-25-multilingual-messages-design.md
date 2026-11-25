# Manually authored multilingual Discord messages

Status: proposed design, awaiting user review. No feature code deployed yet.

## Intent and confirmed requirements

Extend the existing Ticket bot with a web console for publishing manually
written messages in TH, EN, JP, CN, KR and VN. This is a content-management
feature, not a machine-translation service. Discord output must use normal
messages with a language dropdown and no embeds or framed containers.

The user confirmed that selecting a language shows a private response to that
reader; the public message and other readers' language selections stay unchanged.
The user also confirmed adding the feature to the existing bot with a web console.
Keep the existing unlimited tickets and ticket-permission fixes working.

## Approach and alternatives

Chosen in conversation: extend the existing bot, with a browser-based console.
Reuse its Discord connection and guild configuration; create a separate loopback
HTTP listener for the console so its login and traffic do not pass through the
existing assign-role API's request-body logger or API-key middleware.

Alternative: a separate bot and console. This isolates deployments but needs
another Discord application/token, permissions and process. The user selected
the existing bot instead.

Alternative: Discord commands and forms alone. This avoids a web app but is a
poor fit for detailed editing, previews and comparing six language variants.

## Authoring and console

Provide a list of message documents, search, create, duplicate and delete-draft
actions, plus a document editor with six language tabs. Each document has an
internal title, default language, ordered/enabled languages and optional emoji
per language. Internal titles do not have to appear in the Discord message.

Proposed default: TH first. CN means Simplified Chinese, with editable text so
the author can use Traditional Chinese instead. Display labels are TH, EN, JP,
CN, KR, VN; canonical language keys are th, en, ja, zh, ko, vi.

Use a rich-text editor whose toolbar produces Discord-supported formatting:
headings, bold, italic, underline, strikethrough, spoiler, lists, quotes, inline
code, code blocks and links. Provide an exact Discord Markdown source mode and
a Discord-style preview. Preserve Unicode, newlines and emoji. Fonts, arbitrary
text colors, tables and Word page layouts are outside Discord message support.
Do not silently strip unsupported pasted formatting: normalize it and make the
preview authoritative before publishing.

Load the server's custom emojis into a searchable picker; support static and
animated emojis in content and in language dropdown options. If an emoji has
been deleted, show an actionable validation error or retain a Unicode fallback.

Proposed media support: attach images/files per language, with a conservative
8 MiB per-file console limit, at most ten files per document variant, and MIME /
extension checks. Preview images and show filenames for other attachments.
Keep media in private server storage; only the bot uploads it to Discord.

Save draft content explicitly and preserve dirty edits on accidental navigation.
Show draft/saved/published states, validation errors and a publication history.
Browser local storage must not contain bot tokens or console credentials.

## Publishing and reader behavior

The console selects a target channel and shows a final preview before Send.
Publish only variants that have manually supplied content; require the chosen
default language to be complete. Do not silently substitute another language.

The public post shows the default variant as ordinary text, followed by a
dropdown with enabled, non-empty variants in the configured order. Use readable
native language names alongside short codes and optional custom/Unicode emojis.
Do not ping @everyone, roles or users by default. Explicit mention-ping behavior
may be enabled deliberately in the publish form; never ping from a private
language response.

Selecting a language acknowledges the interaction promptly and displays that
variant ephemerally. Include the same language dropdown in the private response
so the reader can switch again. Readers never edit the shared public message.
Route interactions by durable document/publication IDs rather than collectors
that disappear when the bot restarts.

Ordinary bot messages have a 2,000-character content limit. Split long public
content at safe paragraph/line boundaries into an ordered message group with
the dropdown on the last message. Maintain code fences and inline formatting
across chunks. Long private content uses pages with Previous/Next controls and
the language dropdown, avoiding a flood of responses. Validate and preview the
number of messages/pages before publication.

Saving a draft does not immediately change live posts. Proposed workflow:
Publish new / Update selected published post. Editing a live publication is an
explicit action and updates its grouped messages and language snapshot. Track
each target channel/message group independently. Deleted messages or lost
permissions produce actionable errors, not a silent duplicate post. A failed
initial publish cleans up newly created partial messages where possible and
records any cleanup failure.

Builder decision after design review: public updates are resumable operations,
not atomic transactions. Persist the old/new snapshots, target message IDs and
step progress before changing Discord. If a step fails, expose a repair-required
state in the console and resume the same operation on retry without creating a
second publication. During an unfinished update, new interactions on that public
publication return a private retry-later message. Switch its active snapshot only
after the whole group is consistent. Reconcile idempotent edits and deletions;
use persisted Discord nonces for newly sent messages where supported and detect
ambiguous sends before retrying them.

Existing private responses stay pinned to the immutable snapshot that created
them, including their pagination and attachments. Encode a durable snapshot ID
in component routing. Retain published snapshots and their referenced media;
do not garbage-collect them as part of ordinary draft saving or publication updates.

## Persistence and deployment

Use a separate atomic JSON store for documents, publication snapshots, settings
and IDs under data/, with a serialized mutation queue covering read-modify-write
operations. Do not mix this state into tickets.json or the store's product DB.
Store media under data/multilingual-media/. Validate IDs and paths; protect
against traversal and concurrent overwrite. Back up state and media before
deployment and document restoration.

Implementation proposal: keep CommonJS Node/Express on the server, use a small
bundled browser editor with an established rich-text library, and serve compiled
assets from the console listener. Implementation detail and exact editor library
are left to the builder; Discord Markdown serialization fidelity is mandatory.

Bind the console to 127.0.0.1:3710 only, configurable via environment. Require a
dedicated console password/session, login throttling, HttpOnly/SameSite cookies,
CSRF protection for mutations and origin checks. Do not reuse or expose TOKEN,
DATABASE_URL or the assign-role API key. Keep secrets out of frontend bundles,
URLs, access logs and git. Server-side authorization applies to all endpoints.

Create a dedicated SSH alias forwarding local 3710 to VPS 127.0.0.1:3710, plus
a PowerShell launcher that detects an existing listener, verifies console health
and reuses a valid tunnel. If SSH must start, launch hidden with ExitOnForwardFailure
and keepalives. Do not take over an unrelated listener. Provide a stop command
that targets only this launcher-managed tunnel.

Do not add a second gateway login for the running production bot. Deploy code
and compiled assets with backup and rollback paths, run tests on Linux, restart
only the existing bot's PM2 process and confirm console health and Discord ready.

## Test channel and rollout

Live guild inspection found:
- Dev Team: 747088776303476776
- Admin: 1509994500431417466

Create a new private text channel for this feature's tests. Deny ViewChannel to
@everyone and allow it to Dev Team, Admin and the bot; allow appropriate read,
send and history permissions. Verify effective permissions using representative
non-admin members before posting any test content. Discord administrators and
the guild owner inherently retain access; do not claim they can be excluded.

Until a deliberate production publish action is chosen, console publishing is
restricted server-side to this test channel. A configurable production channel
allowlist and an explicit console production-mode action enable launch later.
Do not post multilingual test content to public channels or send test LINE alerts.

## Acceptance and verification

- Unit tests for six languages, validation, default/order, custom emojis,
  formatting-aware chunk/page handling and private interaction routing.
- Persistence/concurrency tests, failed publish/update recovery and restart
  continuity; original ticket tests continue to pass.
- HTTP tests for login, session expiration, CSRF, path safety, uploads, channel
  restrictions and forbidden unauthenticated writes.
- Browser checks for rich text/source round trips, preview, save/reload, media,
  default/order settings, publication status and narrow-screen usability.
- Linux runtime checks and a verified SSH tunnel from the user's Windows machine.
- Live Discord test posts for all six variants with no embeds; verify group
  layout and dropdown payloads through the API. A real user click is required
  for final end-to-end verification of Discord's ephemeral rendering; API and
  interaction-handler tests alone must be reported as such.
- Verify test-room visibility, bot readiness, console authentication, unchanged
  ticket behavior and backup locations after deployment.

## Current environment evidence

On 2026-11-25 the existing bot was online under PM2 name botdiscord, working
directory /var/www/BotDiscordTicket, Node 22.23.2. The local SSH configuration
contains aliases for database forwarding (5432) and a different web console
(5001), but neither was listening locally at inspection time. A normal interactive
ssh gamestore-vps process exists; it does not prove a forwarding tunnel exists.
Port 3710 was available on both the local computer and VPS at inspection time.

The working tree contains the previously deployed ticket fixes, uncommitted.
Preserve those changes and the server's untracked staff-roles.json.

## Decisions proposed for review

TH default, Simplified Chinese under CN, scoped publish/update rather than
automatic live changes, media support, password-protected loopback console,
and test-channel-only rollout are proposals by the builder, not prior user
approvals. Approval of this document settles those choices; all other minor
implementation decisions remain with the builder.
