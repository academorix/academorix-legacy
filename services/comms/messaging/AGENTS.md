# messaging — agent notes

- Rules live in `@academorix/domain` (`messaging/threads.ts`, `safety/messaging.ts`).
- Never add a staff delete; never copy a message body into audit or events (notifications get a short preview only).
- Edits never overwrite (2.70): the original stays on `messages` (its trigger still forbids
  UPDATE) and each edit is a `message_edits` row; only the sender, inside the academy's
  `messaging.editWindowMinutes` (default 15, 0 = off).
- The real-time stream (`stream.ts`) delivers `message`, `read` and `update` (reaction / edit) frames (ids only) to thread
  members after a send or a read mark. Tenant and user come only from AuthData — the client
  sends nothing.
- The `messaging-fanout` topic is internal to messaging (only messaging publishes and
  subscribes). Frames carry ids only: no body, subject, name or attachment.

## PII

| Data                                 | Table             | Class                           | Notes                            |
| ------------------------------------ | ----------------- | ------------------------------- | -------------------------------- |
| Message bodies, attachment metadata  | `messages`        | pii / **safeguarding evidence** | kept 7y (minor) / 2y; no edits   |
| Member names, read marks             | `thread_members`  | pii                             |                                  |
| Reports (+ safety concern reference) | `message_reports` | **special** (safeguarding)      | the reporter can't read the case |
| Hidden-for markers                   | `message_hidden`  | internal                        |                                  |
| Edit revisions (bodies)              | `message_edits`   | pii / **safeguarding evidence** | append-only; original kept on `messages`; oversight sees all; purged with the message |
| Reactions (member, emoji)            | `message_reactions` | internal                      | thread members only; purged with the message |
| First-read times (message, reader, time) — row 2.20 | `message_reads` | internal | written when a member opens a thread; never the sender; purged with the message; reports get medians of seconds only (`/internal/messaging/reports/engagement`), never a body or name |
| Pin / archive marks                  | `thread_members`  | internal                        | the member's own view only       |
| Thread/message ids, timestamps      | cache (`messaging/seq/…`, `messaging/log/…`, 60 s TTL); frames | internal | ids only; sent only to thread members |
