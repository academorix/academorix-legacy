# messaging

Threads under the safeguarding rules, ported from the retired fixture adapter.

| Endpoint          | Method | Path                                                                   |
| ----------------- | ------ | ---------------------------------------------------------------------- |
| `messageInbox`    | GET    | `/messages` (`scope=oversight`: DSL only, each read logged; a delivery) |
| `markDelivered`   | PUT    | `/messages/delivered` (`threadId?`; a device received, never a read)   |
| `messageThread`   | GET    | `/messages/threads/:threadId` (marks read)                             |
| `messageContacts` | GET    | `/messages/contacts`                                                   |
| `previewThread`   | POST   | `/messages/preview` (`group: true` plans a group)                      |
| `startThread`     | POST   | `/messages/threads`                                                    |
| `startGroup`      | POST   | `/messages/groups` (`teamId` or `userIds`; everyone sees every reply)  |
| `sendBroadcast`   | POST   | `/messages/broadcasts`                                                 |
| `sendMessage`     | POST   | `/messages/threads/:threadId/messages`                                 |
| `replyPrivately`  | POST   | `/messages/threads/:threadId/reply-privately`                          |
| `markThreadRead`  | PUT    | `/messages/threads/:threadId/read`                                     |
| `muteThread`      | PUT    | `/messages/threads/:threadId/mute`                                     |
| `pinThread`       | PUT    | `/messages/threads/:threadId/pin`                                      |
| `archiveThread`   | PUT    | `/messages/threads/:threadId/archive` (a new message unarchives)       |
| `hideMessage`     | PUT    | `/messages/:messageId/hide`                                            |
| `reportMessage`   | POST   | `/messages/:messageId/report` → `safety.raiseConcern`                  |
| `reactToMessage`  | PUT    | `/messages/:messageId/reactions`                                       |
| `editMessage`     | PATCH  | `/messages/:messageId` (a `message_edits` row; the original is kept)   |
| `searchMessages`  | GET    | `/messages/search`                                                     |
| `stream`          | WS     | `/messaging/stream` (auth, tenant/user from AuthData)                  |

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

## Full messaging (row 2.70)

- **Thread kinds.** `direct` (chosen people, private), `broadcast` (one-way announcement, replies
  go privately), `group` (staff start it with two or more contacts, up to 50 members with the
  guardian copies) and `team` (a team's guardians of minors and adult athletes with the staff
  who started it, up to 250, `messages.broadcast` on the team). In a group or team conversation
  every member sees every reply; a minor is never a team member and the guardian copy applies
  to a group as to a direct thread; with no staff member left nobody posts (families never
  message each other).
- **Delivery.** `thread_members.delivered_at` is the last time one of the member's devices
  received the thread (an inbox fetch, a `message` stream frame or a push acknowledged through
  `markDelivered`; opening or reading also counts). A message is `sent` → `delivered` (every
  other member's device has it) → `read` (`MessageWire.delivery`, `receipts[].deliveredAt`);
  a `delivered` frame tells the senders. The `messages` row is never updated.
- **Voice notes** are message attachments: audio (M4A / AAC / MP3 / WebM / Ogg), up to 5 MB and
  1 to 300 s, declared at `files.requestUpload` (`durationSeconds`), scan-gated like any file.
- **Pictures** render through the files service's WebP variants (`downloadUrl?variant=256|1024`).
- **Link previews** (`unfurl.ts`, internal `messaging-unfurl` topic): after a send or an edit,
  while the academy's `messaging.linkPreviews` is on, the first 3 `https://` links are fetched
  by the server (port 443, public host names only, every DNS answer checked at connect time,
  redirects re-validated, 5 s, 256 KB of HTML, 1 MB image, fixed user agent, no cookie or
  referrer). Title / description / site name land in `message_links`; the image is copied into
  the private bucket as a `link_preview` file owned by the message. The text is cached per
  academy and link for 24 h (`messaging/unfurl/:tenant/:hash`). Purged with the message.
- **Notifications.** A muted member gets no push / email / SMS. With `messaging.pushPreviews`
  on (default) a push carries the first 90 characters and the subject; off, it names the sender
  and says "New message". An attachment name is never included; a voice note reads "Sent a
  voice message".
- **Offline send** (mobile): a text message goes through the device's mutation queue with one
  Idempotency-Key, shown as waiting to send until the server has it.

## Real-time stream

`GET /messaging/stream` (`api.streamOut`, auth, tenant and user from AuthData) delivers `message`,
`read`, `update` and `delivered` frames (ids only) to every member of a thread, on every instance, after a send or a
read mark. The client sends nothing; the stream handler reads tenant and user from AuthData.

**Frames.** `hello` on connect, then `message` / `read` for each committed write where the caller
is a thread member, and `ping` every 25 s. A `message` frame carries
`{ t: "message", threadId, messageId, at }`; a `read` frame carries `{ t: "read", threadId, at }`.
No body, subject, name or attachment is ever included.

**Fan-out.** `messaging-fanout` topic (internal to messaging): the subscription `INCR`s the
tenant's sequence (`messaging/seq/:room`), delivers locally and writes the shared-cache log
(`messaging/log/:room/:seq`, 60 s); every instance holding a connection for the tenant tails it
every 100 ms. Room = the tenant id.

Tests: `realtime.test.ts` (hub and relay), `isolation.test.ts` (cross-tenant stream, groups,
delivery marks, `message_links` RLS), `migrations.test.ts`.
