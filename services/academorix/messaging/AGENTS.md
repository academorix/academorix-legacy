# messaging — agent notes

- Rules live in `@academorix/domain` (`messaging/threads.ts`, `safety/messaging.ts`).
- Never add a staff delete; never copy a message body into audit or events (notifications get a short preview only).
- Read-only academy: only `reportMessage` (a safeguarding concern for the DSL rota) carries
  `tags: ["safety-always"]` (`lib/read-only.ts` SAFETY_ALWAYS); sending, starting threads and the
  rest stay refused.
- Attachments are `message` uploads only (`attachmentsFor` passes `purposes: ["message"]` to
  files' `attachFiles`): a safety record or a document can't be attached to a thread.
- Edits never overwrite (2.70): the original stays on `messages` (its trigger still forbids
  UPDATE) and each edit is a `message_edits` row; only the sender, inside the academy's
  `messaging.editWindowMinutes` (default 15, 0 = off).
- The real-time stream (`stream.ts`) delivers `message`, `read`, `update` (reaction / edit / link preview) and `delivered` frames (ids only) to thread
  members after a send or a read mark. Tenant and user come only from AuthData — the client
  sends nothing.
- Group / team threads (2.70) keep every rule of a direct thread: staff in every thread, the
  guardian copy for a minor, a minor never in a team audience. Delivery marks move only
  `thread_members.delivered_at`, never the `messages` row.
- The guardian copy is checked before a thread exists (ACA-3649): `GET /messages/contacts` marks an
  athlete under 18 with no guardian on record (`noGuardianOnRecord`) and gives every contact the
  server's `blockedReason` (`guardianCopyBlock` = `checkMessageThread` on the pair), so the list never
  offers what `startThread` refuses. The caller's own athlete record decides their age; a missing
  record counts as a minor with no guardian (fail closed), never as an adult.
- Link previews (`unfurl.ts`) fetch only through the guarded `network` (public https on 443,
  DNS checked at connect, redirects re-validated, size and time caps); a client never loads a
  third-party URL. `messaging-unfurl` is internal (ids only).
- The `messaging-fanout` topic is internal to messaging (only messaging publishes and
  subscribes). Frames carry ids only: no body, subject, name or attachment.
- Inbound replies are never lost (ACA-2889): a WhatsApp reply that meets a closed `messages` gate
  (stored OFF, kill switch, or unknown under `whenUnknown: "closed"`) is held in
  `inbound_dead_letters`, shown to nobody, and replayed into its thread through the live insert
  path once the gate is open (the next inbound reply, or the `messaging-inbound-replay` sweep every
  5 minutes): in received order, exactly once per provider message id. The rules are in
  `inbound-replay.ts` (plain Vitest); never read a held body from an endpoint.
- The automatic reply (ACA-2889 follow-up, rule 6 of `inbound-replay.ts`): a held reply's sender
  gets one generic reply, at most once per 24 hours, ONLY while the academy's own stored OFF closes
  messaging (the shared gate's reason `academy_off`, `messagingVerdictForAcademy`): never during an
  outage, an unknown state or the kill switch. The held row is the ledger (`auto_replied_at`,
  migration 10); the send goes through notifications' `inboundAutoReply` after the commit (the
  words are its text catalogue's; never a child's name). Audit: `autoReply` on `message.held`.
- `GET /messages/held-replies` (`held-replies.ts`, rules in `held-notice.ts`): staff see "N replies
  arrived while messaging was off" with links to their own conversations the replies went into
  (replayed in the last 7 days); counts and thread ids only, never a body; a family is refused.

## PII

| Data                                                                              | Table                                                                                               | Class                           | Notes                                                                                                                                                                                 |
| --------------------------------------------------------------------------------- | --------------------------------------------------------------------------------------------------- | ------------------------------- | ------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------- |
| Message bodies, attachment metadata                                               | `messages`                                                                                          | pii / **safeguarding evidence** | kept 7y (minor) / 2y; no edits, except that an erased account's `sender_name` becomes "Deleted user" (migration 8, `member-erasure.ts`)                                                                                                                                                        |
| Member names, read and delivery marks                                             | `thread_members` (`last_read_at`, `delivered_at`)                                                   | pii                             |                                                                                                                                                                                       |
| Reports (+ safety concern reference)                                              | `message_reports`                                                                                   | **special** (safeguarding)      | the reporter can't read the case                                                                                                                                                      |
| Hidden-for markers                                                                | `message_hidden`                                                                                    | internal                        |                                                                                                                                                                                       |
| Edit revisions (bodies)                                                           | `message_edits`                                                                                     | pii / **safeguarding evidence** | append-only; original kept on `messages`; oversight sees all; purged with the message                                                                                                 |
| Reactions (member, emoji)                                                         | `message_reactions`                                                                                 | internal                        | thread members only; purged with the message                                                                                                                                          |
| First-read times (message, reader, time) — row 2.20                               | `message_reads`                                                                                     | internal                        | written when a member opens a thread; never the sender; purged with the message; reports get medians of seconds only (`/internal/messaging/reports/engagement`), never a body or name |
| Pin / archive marks                                                               | `thread_members`                                                                                    | internal                        | the member's own view only; a new message clears every member's archive mark (ACA-449)                                                                                                |
| Link previews (URL as typed, page title / description / site name, image file id) | `message_links`                                                                                     | pii (the URL came from a body)  | RLS ENABLE + FORCE; thread members only; purged with the message (image file too)                                                                                                     |
| Held inbound replies (ACA-2889): provider message id, thread, sender id, received time, body until replayed | `inbound_dead_letters` | pii / **safeguarding evidence** (body) | RLS ENABLE + FORCE; read by no exposed endpoint; the body is cleared on replay (the message row is then the evidence); a live reply leaves its provider id only (no body); kept like the message it becomes (7y minor / 2y) and purged by the daily retention job; the sender's own account export lists the ones still held; audit ids and counts only (`message.held`, `message.replayed`); `auto_replied_at` is the time the sender's one automatic reply was decided (ACA-2889 follow-up: a time only, fixed once written, never a number or the words); the reopening notice reads counts and thread ids only |
| Link preview text per academy + URL hash                                          | cache (`messaging/unfurl/:tenant/:hash`, 24 h)                                                      | internal                        | the page's public text and the URL; never who shared it                                                                                                                               |
| Voice notes                                                                       | `messages.attachments` + `services/platform/files` (`purpose = message`, audio, `duration_seconds`) | pii / **safeguarding evidence** | private bucket, scan-gated; thread members only (files readers); signed per Play, never in a list answer or a client cache, the link good for the note's length plus 60 s (at most 5 min, FU 47); never in a notification |
| Thread/message ids, timestamps                                                    | cache (`messaging/seq/…`, `messaging/log/…`, 60 s TTL); frames                                      | internal                        | ids only; sent only to thread members                                                                                                                                                 |
| Account data export part (spec 057 V.30)                                          | `account-export.ts` (`POST /internal/messaging/account-export`)                                     | pii / **safeguarding evidence** | identity job only; the member's own threads and messages, attachments by name / type / size only; nothing stored, no body in the audit                                                |
