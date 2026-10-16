# messaging — agent notes

- Rules live in `@academorix/domain` (`messaging/threads.ts`, `safety/messaging.ts`).
- The inbox stream carries thread ids only: never put a body, name, count or attachment on a frame, and never take the room from the client (it is `<tenant>:<user>` from AuthData).
- Never add a staff delete; never copy a message body into audit or events (notifications get a short preview only).

## PII

| Data                                 | Table             | Class                           | Notes                            |
| ------------------------------------ | ----------------- | ------------------------------- | -------------------------------- |
| Message bodies, attachment metadata  | `messages`        | pii / **safeguarding evidence** | kept 7y (minor) / 2y; no edits   |
| Member names, read marks             | `thread_members`  | pii                             |                                  |
| Reports (+ safety concern reference) | `message_reports` | **special** (safeguarding)      | the reporter can't read the case |
| Hidden-for markers                   | `message_hidden`  | internal                        |                                  |
| Inbox nudges (thread id, ephemeral)  | cache `messaging/log/:room/:seq` (60 s) | internal    | no content; room is tenant + user |
