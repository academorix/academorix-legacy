# messaging — agent notes

- Rules live in `@academorix/domain` (`messaging/threads.ts`, `safety/messaging.ts`).
- Never add a staff delete; never copy a message body into audit or events (notifications get a short preview only).

## PII

| Data                                 | Table             | Class                           | Notes                            |
| ------------------------------------ | ----------------- | ------------------------------- | -------------------------------- |
| Message bodies, attachment metadata  | `messages`        | pii / **safeguarding evidence** | kept 7y (minor) / 2y; no edits   |
| Member names, read marks             | `thread_members`  | pii                             |                                  |
| Reports (+ safety concern reference) | `message_reports` | **special** (safeguarding)      | the reporter can't read the case |
| Hidden-for markers                   | `message_hidden`  | internal                        |                                  |
