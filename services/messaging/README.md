# messaging

Threads under the safeguarding rules, ported from `packages/api/src/fixtures/messaging.ts`.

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

- Staff + a minor ⇒ a guardian is copied; families message staff, never each other; broadcasts
  reach guardians of minors and adult athletes, replies go privately to the sender.
- **Staff can't delete**; a family member may hide a message from their own view. The
  `messages` trigger refuses any UPDATE and any DELETE before `retain_until`.
- **Retention cron** `messaging-retention` (03:30 daily): 7 years for a thread with a minor,
  2 years otherwise; purges are audited (`message.purged`).
- Attachments are file ids from the files service (`fileIds`), attached with the thread's members as readers.
- Message bodies never enter the audit chain.

Tests: `messaging.test.ts` (8, incl. isolation), `migrations.test.ts` (2).
