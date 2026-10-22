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
| `muteThread`      | PUT    | `/messages/threads/:threadId/mute`                          |
| `hideMessage`     | PUT    | `/messages/:messageId/hide`                                 |
| `reportMessage`   | POST   | `/messages/:messageId/report` → `safety.raiseConcern`       |
| `stream`          | WS     | `/messaging/stream` (auth, tenant/user from AuthData)       |

- Staff + a minor ⇒ a guardian is copied; families message staff, never each other; broadcasts
  reach guardians of minors and adult athletes, replies go privately to the sender.
- **Staff can't delete**; a family member may hide a message from their own view. The
  `messages` trigger refuses any UPDATE and any DELETE before `retain_until`.
- **Retention cron** `messaging-retention` (03:30 daily): 7 years for a thread with a minor,
  2 years otherwise; purges are audited (`message.purged`).
- Attachments are file ids from the files service (`fileIds`), attached with the thread's members as readers.
- Message bodies never enter the audit chain.
- **Mute** (`muteThread`, `until`: `8h` · `1w` · `forever` · `off`): `thread_members.muted_until`
  for the caller only. A muted member gets no push / email / SMS intent for the thread but still
  sees the message, its unread count and the stream frame. The guardian copy on a staff ↔ minor
  thread can't mute (`failed_precondition`); inbox rows report `muted` / `mutedUntil` / `canMute`.
- Clients (`useMessageInbox`, `useMessageThread`) follow the stream and poll every 60 s only
  while it is down.

## Real-time stream

`GET /messaging/stream` (`api.streamOut`, auth, tenant and user from AuthData) delivers `message`
and `read` frames (ids only) to every member of a thread, on every instance, after a send or a
read mark. The client sends nothing; the stream handler reads tenant and user from AuthData.

**Frames.** `hello` on connect, then `message` / `read` for each committed write where the caller
is a thread member, and `ping` every 25 s. A `message` frame carries
`{ t: "message", threadId, messageId, at }`; a `read` frame carries `{ t: "read", threadId, at }`.
No body, subject, name or attachment is ever included.

**Fan-out.** `messaging-fanout` topic (internal to messaging): the subscription `INCR`s the
tenant's sequence (`messaging/seq/:room`), delivers locally and writes the shared-cache log
(`messaging/log/:room/:seq`, 60 s); every instance holding a connection for the tenant tails it
every 100 ms. Room = the tenant id.

Tests: `realtime.test.ts` (hub and relay), `isolation.test.ts` (cross-tenant stream), `migrations.test.ts` (2).
