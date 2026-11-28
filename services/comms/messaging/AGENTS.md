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
- Link previews (`unfurl.ts`) fetch only through the guarded `network` (public https on 443,
  DNS checked at connect, redirects re-validated, size and time caps); a client never loads a
  third-party URL. `messaging-unfurl` is internal (ids only).
- The `messaging-fanout` topic is internal to messaging (only messaging publishes and
  subscribes). Frames carry ids only: no body, subject, name or attachment.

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
| Link preview text per academy + URL hash                                          | cache (`messaging/unfurl/:tenant/:hash`, 24 h)                                                      | internal                        | the page's public text and the URL; never who shared it                                                                                                                               |
| Voice notes                                                                       | `messages.attachments` + `services/platform/files` (`purpose = message`, audio, `duration_seconds`) | pii / **safeguarding evidence** | private bucket, scan-gated; thread members only (files readers); signed per Play, never in a list answer or a client cache, the link good for the note's length plus 60 s (at most 5 min, FU 47); never in a notification |
| Thread/message ids, timestamps                                                    | cache (`messaging/seq/…`, `messaging/log/…`, 60 s TTL); frames                                      | internal                        | ids only; sent only to thread members                                                                                                                                                 |
| Account data export part (spec 057 V.30)                                          | `account-export.ts` (`POST /internal/messaging/account-export`)                                     | pii / **safeguarding evidence** | identity job only; the member's own threads and messages, attachments by name / type / size only; nothing stored, no body in the audit                                                |
