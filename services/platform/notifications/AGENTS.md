# notifications — agent notes

- `emitIntents` delivers per chunk, not per recipient (`fanout.ts`, `batch-reads.ts`): shared reads once
  (batch scope, this request only), recipient sets read in one query / one call, inbox rows by one
  multi-row INSERT ... ON CONFLICT DO NOTHING, dispatch in groups of 50 (one claim per group, each
  row's outcome in its own transaction, as every dispatch). A `messages` intent keeps the
  per-recipient `deliverIntent` (its hourly email limit locks per thread). Every recipient gets
  exactly the rows `deliverIntent` writes: `fanout-rows.test.ts` pins them
  (`__snapshots__/fanout-rows.json`; change the pipeline, not the snapshot).
- Producers never send: they publish a typed event (or call `emitIntents`) and this service
  decides per channel with the domain's `shouldDeliver`. Mandatory / urgent rules are the domain's.
- Never log an email address, push token or provider key: adapters redact to a hash / code.
- Push text names no child (spec 050 Requirement 15.2): a safeguarding, attendance, document or
  progress push sends kind-only words (`text-copy.ts` `kindOnlyPush` / `pushNotice`, through
  `channelText`), never the producer's title and body; an academy's push wording fills its default
  slots with those words and reads none of the notice's data. Only an emergency alert keeps its
  broadcast words. A new producer in those categories is added to `push-privacy-samples.ts`
  (`push-text.test.ts`, `push-channel-text.test.ts`). The one push that names a child is the
  own-child match goal (ACA-368 CTO ruling, 28 Nov): below.
- Suspended academy: the inbox and counts show only the child-safety notices (`safeguarding`, and
  staff's `incident_reported_staff`): never message previews, billing or marketing.
  `markNotifications` carries `safety-always`; while the academy is read-only or suspended it marks
  exactly those notices ("all" = those; a named id outside them gets the guard's own refusal).
- Read-only academy: `registerPushDevice` / `unregisterPushDevice` carry `tags: ["safety-always"]`
  (`lib/read-only.ts` SAFETY_ALWAYS) so a guardian or coach on a new phone still gets emergency
  pushes. Delivery (`emitIntents`, subscriptions, crons) never runs the guard. Everything else
  stays refused.
- Email addresses are fetched per send from identity and not stored; SMS numbers from people
  (`contactPhones`), the same way.
- The automatic reply (`inbound-auto-reply.ts`, ACA-2889 follow-up) is internal and messaging's to
  decide: it sends the text catalogue's generic line (`inboundAutoReplyText`, never a child's name
  or the academy's own copy) as a WhatsApp session text, only to a member's number that wrote to the
  academy within the 24-hour window, never after a STOP, once per idempotency key. It answers a
  status word; the number and the words are never logged or stored.
- SMS goes only through `providers/` (the port). Never log a number, a body or a credential; a
  provider error is its code (`ProviderError.providerCode`). WhatsApp the same, through
  `providers/whatsapp.ts` only.
- Public webhooks verify a signature before reading anything (Svix for Resend, the SNS certificate + topic ARN for Amazon SES, X-Hub-Signature-256
  for Meta, per-provider for SMS); a missing secret answers 503 and logs an error.

- The managed SMS / WhatsApp monthly allowance (`quota.ts`) never meters or blocks the owner's
  never-metered list (the domain's `isBillingExemptNotice`: every safeguarding kind, the incident
  reports, the family's attendance / check-in notices `attendance.session_update`, `checked_in`,
  `marked_absent`, `marked_late`, and the account security notices `account.new_sign_in`,
  `password_changed`, `access_changed`): they go out over the limit and don't count toward it
  ("never blocked" and "never metered" are one rule: there is no sent-but-counted state); the console's usage figure reports them apart (`notCounted`). Their SMS / WhatsApp words are
  Academorix's fixed wording (`fixedTextWording`): an academy override is refused on save and
  ignored when sending, so nothing rides on them free of the allowance. It is billing only: quiet
  hours, digests, mutes and opt-in are unchanged (an attendance text still needs the opt-in). The
  check is made on SMS; WhatsApp never carries the child-safety kinds today (`TEXT_POLICY`), so
  there the check is a backstop, while opted-in attendance texts do go by WhatsApp and are exempt
  there too. A digest is metered unless every notice in it is on the list (`quota-safety.test.ts`).
  Of the account security kinds `access_changed` is emitted as a notice by one producer, the staff
  credential-expiry reminder (care/safety `internal.ts`, 30 / 14 / 7 / 0 days before a background
  check, licence or first-aid certificate lapses): that reminder is therefore free and unblocked by
  text, worded "Your access changed. Open the app for details." Identity mails the new sign-in and
  password notices itself and never texts them. Identity also emits a member's own recovery notices
  (ACA-2768, `account.member_recovery_requested` / `_completed`): `TEXT_POLICY` "always" (SMS every
  time, not steered by the matrix, still only where the academy runs SMS and to a verified number),
  words in fifteen languages (`accountRecoveryNotice`, `text-copy.ts`), and the request's own
  "This wasn't me" page as a secure short link (`memberRecoveryTextLink`: only the sign-in host's
  `/recover/cancel#t=…`, lapsing with the notice). Not in the template catalogue: no academy wording.

- Match Day alerts (`match-notices.ts`) follow competition's `match-events` (ids only); who gets
  what is the pure `matchIntents` in `@academorix/domain`. Goal / full-time alerts need
  `match.goalPush` and the member's "Live match alerts"; injury notices `match.live`. Owner
  decision (28 Nov): a goal names the scorer (first name) only to the scorer's own guardians
  (`guardian_links`) and the scorer themself (scheduling `teamAudience` `selves`), as
  `schedule.match_goal_own_child`; that is decided per recipient on the server, never by the app.
  Every other recipient (a team-mate's family, staff) gets `schedule.match_goal`, whose push carries
  the team and score and never a child's name or athlete id ("Goal! <team> <score>", ACA-368 CTO
  ruling 28 Nov); an academy's wording for it may place only the common slots, never another data
  field (`copy.ts` `LISTED_VARIABLES_ONLY`). Pinned by `match/notices.test.ts`, `push-text.test.ts`,
  `push-channel-text.test.ts` and `copy.test.ts`.

- Announcements fan out in the background (ACA-2120, `announcement-fanout.ts`): the endpoint and the
  scheduled-announcement cron record the announcement (`sending` / `scheduled`) and publish
  `announcement-fanout` batches of 50 (ids and offsets only); the subscription records each batch
  through `deliverIntents`. Never send an announcement inline in a request. Idempotent per recipient ×
  channel: the inbox row (`announcement:<id>:<user>` dedupe key) is claimed before any channel, and
  `dispatchDue` claims queued deliveries with FOR UPDATE SKIP LOCKED. Progress (feed, senders only)
  is read from inbox + delivery rows, never a second counter. Create is idempotent per
  (tenant, creator, Idempotency-Key) under a unique index (migration 21): only the request that
  inserted the row publishes. Release sets `sending` BEFORE publishing (undone on a publish
  failure). A recipient that cannot be sent to (final attempt, permanent error, or a send stalled
  30 minutes, swept by the deliveries cron) gets a failed delivery row and the announcement ends
  `sent_with_failures`. Each fan-out slice is ONE `deliverIntents` batch (below); should the batch
  throw, its recipients are tried one by one so one failure never holds back the others. Logs and
  delivery rows carry an error code or name, never an ORM message.
- Batched delivery (ACA-2242 on today's `fanout.ts`). Every bulk sender (`emitIntents`,
  announcements, `deliverMarketing` per send time) records through `fanout.ts` `deliverIntents`;
  never loop `deliverIntent` over recipients.
  - `emitIntents` (the emergency fan-out) dispatches inside the call (ACA-2249): each chunk's
    emergency pushes (priority 0) as soon as the chunk is written, then every chunk's other rows;
    50 notifications a claim, up to `notifications.dispatch.concurrency` sends at once (each in its
    send slot). An email to a recipient the batch knows has no address takes no provider token.
    Safety's emergency hand-off passes `pushesOnlyInline`: only the emergency pushes are sent in
    the call, every other row goes to the lanes (urgent first), so its next chunk never waits on
    the email provider's 10 / s (`batched-delivery.test.ts`: 1,200 recipients with addresses, in
    the hand-off's chunks, every push within 30 s). Announcements and marketing pass `lanes`: the rows are recorded the same way, nothing is sent
    inside the call, and the dispatch lanes are woken (urgent first). While a provider is paused
    (429 / throttle), `emitIntents` hands its chunk to the lanes too instead of waiting on it.
  - Every delivery row carries its `priority` (`core.ts` `deliveryPriority`), written by both
    `deliverIntent` and `fanout.ts`.
  - The recipients' digits are read with settings' `memberDigitsInternal` (500 a call) into the
    batch scope; anyone it did not answer for is read alone, as before.
- Dispatch lanes (`dispatcher.ts`, migration 25). `deliveries.priority`: 0 is a safeguarding push,
  1 any other safeguarding channel, 5 transactional, 8 bulk (announcements, marketing).
  - `notification-dispatch-urgent` takes only priority ≤ 1. `notification-dispatch` takes every due
    row, priority first. The deliveries cron is the backstop and drains urgent rows first. A lane
    message only wakes a dispatcher; the rows are the queue.
  - A run claims 50 rows (FOR UPDATE SKIP LOCKED, `sending` with a `claimed_until` lease and
    `provider_call_at` cleared; the lease is the database's clock, as the claim's), reads the
    academy's facts once for the run (`batch-reads.ts`), and sends up to
    `notifications.dispatch.concurrency` at once. ACA-2185's `provider_call_at` (migration 22) is
    the one pre-send mark: committed right before EVERY provider call (any channel, any category),
    in its own transaction BEFORE the send's transaction locks the row (ACA-2211). Each outcome is
    committed alone; the erasure check, the lost-placeholder guard and `afterSend` (ACA-2272) are
    unchanged.
  - A claim whose lease ran out with no mark goes back to `queued` and is sent once
    (`releaseInterruptedClaims`).
  - The reaper (`notifications.sending.stuckMinutes`, default 15 minutes) puts back an unmarked
    `sending` row that is safeguarding (ACA-2185) or was leased. An emergency push (priority 0) that is marked but unfinished is put back ONCE
    (`resent_at`, migration 26; CTO ruling 25 Nov), carrying the same delivery id as its
    idempotency key. Found unfinished again, or its re-send failing, it is `failed` with no further
    retry. Every other row, and every other marked one, is failed for a person, with no automatic
    retry: the provider may have it. A safeguarding row it touches raises the "safeguarding
    delivery interrupted" error log (ids and counts only).
  - An emergency push that failed for good (priority 0, `failed`, no retry left, last 24 h) is
    reported on `emergency-delivery-failed` by the deliveries cron (`reportUndeliveredEmergencies`;
    `undelivered_reported_at` is the outbox mark): safety marks the recipient "not delivered" in the
    roll-call and its emergency heartbeat predicate goes unhealthy. Ids and a time only.
  - ACA-2251: an emergency push that could not go at all is reported the same way with
    `reason: "no_device"`: `bounced` (every token dead), or `skipped` with "no registered device".
    `deliverIntents` writes that skipped push row (priority 0) for an emergency alert to a member
    with no working device, as the outbox; the plan itself is unchanged (the SMS fallback still
    sees "no push"). "no_device" is logged as a warning, never paged, and never holds safety's
    heartbeat; "failed" keeps the `emergency delivery failed` error log.
  - The delivery id is the idempotency key per recipient × channel (email, SMS; push carries it in
    the message data as `deliveryId`, since Expo and Web Push take no key).
- Provider limits (`rate-limits.ts`): one token bucket per provider at
  `notifications.dispatch.perSecond.<provider>`, read through `settings.platformValues` and kept a
  minute (`core.ts` `dispatchPaceEntries`). The platform settings are operator only; the
  defaults come from the providers' published limits, cited in the file. A 429, throttle or 5xx
  answer pauses the provider (Retry-After, else 1 s doubling to 30 s), and the row takes the domain
  retry. Under `encore test` nothing is paced unless a test calls `overrideProviderRates`.

## PII

| Data                               | Table                          | Class                | Notes                                                                |
| ---------------------------------- | ------------------------------ | -------------------- | -------------------------------------------------------------------- |
| Expo push tokens                   | `push_devices.token`           | pii (device address) | revoked on DeviceNotRegistered                                       |
| Browser push subscriptions (endpoint + keys) | `push_devices.token` (`webpush:…`, platform `web`) | pii (device address) | revoked on 404 / 410 and on console sign-out; endpoint limited to known push services |
| Notification titles / bodies       | `notifications`                | internal             | ids and amounts in `data`; no card data                              |
| "Let AI draft this" hint (`ai.hints`, off) | `notifications.ai` (kind, capability, public record id) | internal | attached at delivery only when `assistant.aiHintAllowed` says yes (flag, academy AI on, the recipient's grants, the child's AI consent; never safeguarding / medical / emergency); shown in the inbox only while the flag is on and the reader keeps "Suggest AI on tasks"; never in push, email, SMS or WhatsApp (`ai-hints.test.ts`) |
| Preferences, quiet hours, timezone | `preferences`                  | internal             | per user                                                             |
| Guardian ↔ athlete links           | `guardian_links`               | internal             | read model of people.guardian-linked                                 |
| Announcement recipients            | `announcements.recipient_ids`  | internal             | user uuids resolved at send time                                     |
| Recipient email addresses          | —                              | pii                  | read from identity per send, never stored                            |
| Background jobs (20.14, V2 / V3)   | `background_jobs`              | internal             | starter user id, label, counts, failure reason, producing service, attempts, opaque dedupe / lock keys (hashes or scope ids, never content); read and retried by the starter only; the sweeper reads ids across academies, then changes each inside its own |
| Announcement read receipts (row 2.20) | `announcement_reads` | internal | (announcement, recipient, first-read time); only a recipient leaves one; reports get counts per announcement via `/internal/notifications/reports/engagement`, never a name |
| Announcement audience label        | `announcements.audience_label` | public               | scope / team names only ("Guardians in U12")                         |
| Recipient / author display names   | —                              | pii                  | identity per read (delivery log, feed, preview sample), never stored |
| SMS numbers                        | `deliveries.to_hash`, `deliveries.provider_ref` | personal (linkable) | SHA-256 only; the hash is unsalted SHA-256 (`sha256Hex`, `packages/figentra/backend-kit/src/core/token-crypto.ts:92`), so it is linkable to the number; numbers read from people per send, never stored; on `account-erased` the member's hashes and provider message ids (which find the number at the provider) are cleared, and a delivery written for them afterwards keeps neither (`deliveries_forget_erased` trigger, ACA-2211) |
| BYO provider credentials           | settings `secret_values` (`notifications.providers.sms.<provider>.credentials`); former `provider_credentials` rows moved on first use | secret | sealed by settings under the academy data key; read only by this module (`settings.moduleSecret`); write-only, never returned or logged; written only with `notifications.providers.manage` (owner / admin; never a guest of an organization that requires single sign-on, ACA-2676) |
| Suppressed email addresses         | `email_suppressions.to_hash`   | personal (linkable)  | SHA-256 only (hard bounce / complaint from Resend or Amazon SES, by configuration), per academy; unsalted, so linkable to the address; kept on `account-erased` (a suppression is the record not to message the address; the privacy ruling ACA-2203 keeps SMS / WhatsApp STOPs the same way, as `text_suppressions`) |
| Match alerts (Match Day, `match-notices.ts`) | `notifications`        | internal             | goal / full time to opted-in families with no child's name or athlete id (the team-family goal push carries team and score, no name); the one named alert (first name) to the scorer's own guardians and the scorer themself only, decided per recipient server-side (ACA-368 CTO ruling 28 Nov); injury flags to medical staff + the child's guardians, no name or detail, never broadcast |
| "Live match alerts" choice         | settings `notifications.match.liveAlerts` (user scope) | internal | the member's own opt-in; off by default                       |
| WhatsApp numbers                   | `whatsapp_contacts.to_hash`, `deliveries.to_hash` | personal (linkable) | SHA-256 only; the hash is unsalted SHA-256 (`sha256Hex`, `packages/figentra/backend-kit/src/core/token-crypto.ts:92`), so it is linkable to the number; window + STOP state; numbers read from people per send; on `account-erased` the rows of the member's own numbers are deleted, found through their deliveries and `contact_members` on either channel (a number also another member's, by delivery or link, stays), a STOP row too once its STOP is on `text_suppressions` (`suppression_listed`); an unlisted STOP (before the list) stays with its window cleared; then their `deliveries.to_hash` is cleared (`member-erasure.ts`, ACA-2203); a lead's window (lead messages) has no member link and is not reached by member erasure |
| Assistant WhatsApp sender (ACA-2733) | `assistant_whatsapp_contacts` (`number_hmac`, `last_inbound_at`, `opted_out_at`), `assistant_whatsapp_inbound` (Meta message id, time); topic `assistant-whatsapp-inbound` | personal (keyed HMAC); the event carries the sender's number and own text | global by design (the assistant number is Academorix's): no person, academy, delivery or plain hash stored; the number only as the suppression list's keyed HMAC (`PhoneHashKey`); a window with no STOP deleted after 24 h, a STOP kept until START; message ids purged after an hour; the event's number and text go only to the assistant channel adapter, never logged, never to messaging; ACA-2734: a pressed button or picked row adds its reply id (`ax.…`, never a record id), its title and the answered message id; the assistant's templates carry fixed words and at most a date, never a name, record or contact |
| SMS STOP state (FOLLOWUP-G)        | `sms_contacts.to_hash`, `opted_out_at` | personal (linkable) | SHA-256 only; the hash is unsalted SHA-256 (`sha256Hex`, `packages/figentra/backend-kit/src/core/token-crypto.ts:92`), so it is linkable to the number; a STOP stops every SMS from that academy to the number (transactional too) until START; every STOP is also written to `text_suppressions` (ACA-2203); on `account-erased` the member's rows go like `whatsapp_contacts`, a listed STOP row included (the list holds the STOP); an unlisted STOP (before the list) stays, as the number may be shared with a member the delivery log doesn't show (ACA-1681); the hash is recorded on a delivery even when STOP skips it, but a STOP is attributed (marketing opt-out) only to a member whose text the provider took, never to one a STOP skipped (`stopSender`, ACA-2211) |
| SMS / WhatsApp suppression list (ACA-2203) | `text_suppressions` (channel, number_hmac, key_id, opted_out_at) | personal (pseudonymous) | the privacy ruling ACA-2203: a STOP kept as an HMAC-SHA-256 of the E.164 number keyed with `secret("PhoneHashKey")` (a keyring; the development key writes until it is set and always matches), the channel, the academy and the opt-out time; no user, person, delivery or plain hash; every SMS / WhatsApp send checks it first (dispatcher, lead messages, test and verification texts); only a START from the number deletes it; never changed by `account-erased`; deleted with the academy (tenant erasure); RLS ENABLE + FORCE (`text-suppressions.ts`) |
| Member ↔ number links (ACA-2211)   | `contact_members` (channel, to_hash, user_id, last_at) | personal (linkable) | written per SMS / WhatsApp send and per test send to oneself, never for a lead; read only by member erasure to find contact rows a delivery no longer shows (an email fallback hop, a test send); the member's links are deleted on `account-erased`; RLS ENABLE + FORCE |
| Erasure marks (ACA-2211)           | `erased_members` (user_id, erased_at) | internal | user id and time only; nothing is sent to the member afterwards (dispatcher, digests, WhatsApp fallback) and no hash, provider id or link is written for them; RLS ENABLE + FORCE |
| Family invite texts (NS11)         | `notifications` / `deliveries` (kind `announcements.family_invite`), `short_links` | internal | data: invite id, secure short link (its target holds the invite token: the credential), expiry; never in the inbox; kind-only words, never a child's name |
| Marketing consent read model       | `marketing_consents`           | internal             | user id × channel × value; kept in step by marketing                  |
| Short links (row 20.21)            | `short_links`, `short_link_scans` | internal          | target URL on an Academorix host only; scans are (code, UTC day) counts — no IP, UA, device or user — and only for a public QR code: a message link (SMS, WhatsApp, push) or a secure code is never counted (ACA-2146, ui.md 5g.16); the resolver is rate-limited per IP (salted hash only) |
| Workflow runs (BL 14.15, `message-fallback`) | `workflow_runs`, `workflow_steps`, `workflow_outbox` (RLS), `workflow_queue` (global: ids and times) | internal | delivery id in, hop channel + status out, provider error codes; never a number, address or body; runs view shows names, states and codes only |
| Academy notification wording (2.47) | `notification_template_overrides` | internal          | academy-written copy + editor user id; `{{variables}}` limited to the per-key allow-list in `copy.ts` (no contact details); audit records ids / status / version, never the copy |
| Platform notification wording (move 7) | `platform_copy_versions` (migration 28; global by design, no tenant column, code-enforced) | internal | Academorix's own default copy per catalogue key, language and channel, every version kept (draft / published / withdrawn) + the operator's user id and change note; written only through the internal `/internal/ops/notifications/platform-copy*` endpoints behind support's operator gate (`/support/operator/notification-copy*`: every operator reads; roster `platform_config`, second factor and a reason on every write); `{{variables}}` limited to the same per-key allow-list as an academy's copy (`copy.ts`), so no contact details; delivery reads only the newest non-draft version per language, under the academy's own wording and over the built-in text; the operator trail records key / language / channel / version, never the copy |
| Preview recorded inbox (row 14.25) | `test_outbox` (RLS ENABLE + FORCE; `tenant_id NULL` system rows for messages of no academy) | pii (fake demo data) | every send of a preview's fake providers: number / address / push user id, text, subject, Verify codes; written only where `services/platform/service-kit/provider-mode.ts` allows fakes (`encore test`, previews), never staging / production; read and cleared only through support's operator-only `/ops/test/outbox` |
| Website form mail (the family's confirmation code and copy, the staff notice): sent to the address or number typed on a public form | — (`site-form-mail.ts`; nothing stored here: marketing holds the request until the code is confirmed) | pii | internal only, marketing calls with the tenant it resolved from the host; the code and the recipient are never logged (a refused send logs a status and an error word only; the idempotency key is a SHA-256); the family's copy carries the reference and session words, never another family; the SMS goes only through the academy's own verified provider |

Preview fakes (row 14.25): where `fakeProviders()` holds (a preview), `providers/preview.ts` replaces the network send of
SMS and WhatsApp, `channels.ts` that of email and push, and the managed SMS / WhatsApp accounts and the Resend Svix
secret become the fixed `PREVIEW_SIGNING` values, so recorded callbacks replay through the real webhook code. The inbox
id is the provider message id a delivery keeps.

The assistant's own WhatsApp sender (ACA-2733, `whatsapp-interactive.ts`): a second number, never the messaging one.
Every webhook event is routed by the receiving number (`whatsappSenderFor`); the assistant number's inbound is published
only as `assistant-whatsapp-inbound` (number + text, no academy or user) for the assistant channel adapter and never
reaches `whatsapp-inbound` or a thread; its STOP / START act on the assistant number only. See README "WhatsApp".
ACA-2734: interactive messages (reply buttons, lists) and text only inside the 24-hour window; outside it only the
assistant's own templates approved as UTILITY in the language (`whatsapp-assistant-templates.ts`). A reply is read
only from Meta's reply types (`button_reply`, `list_reply`, a template quick reply), never from typed text, and its id
is a reply id the adapter re-checks; a template never carries a name, a record or a contact.

Inbound WhatsApp replies (backlog 13.6): a plain reply publishes `whatsapp-inbound` v1 (sender user id + the sender's
own text, never a number or hash) for the academy that last messaged the number; `academorix/messaging` appends it to the
sender's latest direct thread (inherits members, guardian copy and retention; never opens a thread).

Short links (row 20.21): `short-links.ts`. SMS and WhatsApp text get a 30-day `go.academorix.com` link to the
notification's screen; email never does (owner decision). A `payments.payment_due` reminder links to commerce's hosted
pay page instead (row 2.59, `reminderPayLink`, minted per send): e-mail carries it whole, SMS / WhatsApp shorten it with
the pay link's own expiry. That short link's target holds the pay token, so treat a reminder's short link as the credential. `GET /go/:code` is public; its one cross-academy read
(`tenantOfCode`) sets the bypass clause for a single `SELECT tenant_id`, then the redirect runs in withTenant.
One link rule (ACA-2146, `apps/academorix/docs/src/internal/standards/ui.md` 5g.16): only a public QR code counts its scans (`countsScans`); a
link in a message to a person and a secure code redirect and record nothing. `GET /go/:code` is limited to 60 resolves
a minute per IP (`goLimits`).
