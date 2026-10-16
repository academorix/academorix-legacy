# messaging

Threads under the safeguarding rules, ported from the retired fixture adapter.

| Endpoint          | Method | Path                                                        |
| ----------------- | ------ | ----------------------------------------------------------- |
| `messageInbox`    | GET    | `/messages` (`scope=oversight`: DSL only, each read logged) |
| `messageThread`   | GET    | `/messages/threads/:threadId` (marks read)                  |
| `messageContacts` | GET    | `/messages/contacts`                                        |
| `previewThread`   | POST   | `/messages/preview`                                         |
| `startThread`     | POST   | `/messages/threads`                                         |
| `sendBroadcast`   | POST   | `/messages/broadcasts`                                      |
| `sendMessage`     | POST   | `/messages/threads/:threadId/messages`                      |
| `replyPrivately`  | POST   | `/messages/threads/:threadId/reply-privately`               |
| `markThreadRead`  | PUT    | `/messages/threads/:threadId/read`                          |
| `hideMessage`     | PUT    | `/messages/:messageId/hide`                                 |
| `reportMessage`   | POST   | `/messages/:messageId/report` → `safety.raiseConcern`       |
| `messages`        | WS     | `/messages/stream` (`api.streamOut`): the caller's own inbox |

- Staff + a minor ⇒ a guardian is copied; families message staff, never each other; broadcasts
  reach guardians of minors and adult athletes, replies go privately to the sender.
- **Staff can't delete**; a family member may hide a message from their own view. The
  `messages` trigger refuses any UPDATE and any DELETE before `retain_until`.
- **Retention cron** `messaging-retention` (03:30 daily): 7 years for a thread with a minor,
  2 years otherwise; purges are audited (`message.purged`).
- Attachments are file ids from the files service (`fileIds`), attached with the thread's members as readers.
- Message bodies never enter the audit chain.
- **Inbox stream** (`stream.ts`, `realtime.ts`): `auth: true`; frames `hello`, `message` (`threadId`
  only), `ping` every 25 s. The room is `<tenant>:<user>` from AuthData, so a socket only hears its
  own caller; the client sends nothing. A nudge is published after the write commits to every
  thread member (the sender's other devices too) on `sendMessage`, `startThread`, `sendBroadcast`,
  `replyPrivately`, and to the caller alone on `markThreadRead` / `hideMessage`. It says "refetch":
  what the caller may read is the REST API's answer (guardian copy, oversight), so no body, name or
  count ever travels on the socket. Fan-out across instances is `lib/realtime/relay.ts` (shared
  cache log, `messaging/seq|log/:room`); a failed nudge never fails the write. A connection ends
  after 30 min so a revoked membership stops within that window; the client reconnects and
  refetches (`useLiveMessages` in `@academorix/api/react`, polling stays as the fallback).

Tests: `messaging.test.ts` (9, incl. inbox stream + isolation), `realtime.test.ts` (6, real cache),
`migrations.test.ts` (2).
