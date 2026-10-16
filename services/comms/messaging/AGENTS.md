# messaging — agent notes

- Rules live in `@academorix/domain` (`messaging/threads.ts`, `safety/messaging.ts`).
- The inbox stream carries thread ids only: never put a body, name, count or attachment on a frame, and never take the room from the client (it is `<tenant>:<user>` from AuthData).
- Never add a staff delete; never copy a message body into audit or events (notifications get a short preview only).
- The real-time stream (`stream.ts`) delivers `message` and `read` frames (ids only) to thread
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
| Thread/message ids, timestamps      | cache (`messaging/seq/…`, `messaging/log/…`, 60 s TTL); frames | internal | ids only; sent only to thread members |
