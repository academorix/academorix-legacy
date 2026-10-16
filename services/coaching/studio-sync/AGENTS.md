# studio-sync — agent notes

- No database here: the document belongs to studio (`board_documents`). Never write studio's
  tables; persist through `studio.saveStudioBoardDocument`, which merges.
- `isolation.test.ts` is the isolation test (same board id in two tenants = two documents, relay
  rooms keyed `<tenant>/<boardId>`, no cross-tenant frames, studio's store only ever gets its own
  tenant's state) and asserts this service stays database-free; `wiring.test.ts` drives the
  `studio-sync-fanout-log` handler. Document rows are isolated in studio's own `isolation.test.ts`.
- Load / persist only from inside the stream handler (the Member's AuthData rides along). Do
  not move persistence onto a bare timer: it would run without a request context.
- The board shape lives in `BOARD_SHAPE` (`@academorix/collaboration`); a board schema change
  that adds a collection must add it there too, or its edits are not shared. Since schema v2 the
  formation object is the `formation` field (whole value); `formationId` stays listed so a v1
  document still reads back and migrates (`migrateBoardContent`) — remove it only once no stored
  document can be v1.
- Ids of new elements must be unique per client in live mode (the console tags them) so two
  concurrent adds never collide on one key.
- Keep limits in `@academorix/collaboration` (`rules.ts`) so client and server agree.

## PII

| Data                                              | Where                                 | Class    | Notes                                                                                       |
| ------------------------------------------------- | ------------------------------------- | -------- | ------------------------------------------------------------------------------------------- |
| Board content (athlete ids on tokens, labels, coach notes) | memory per instance; relay log (60 s) | pii      | same audience as the board (studio's read check); persisted only by studio                 |
| Cursor, selection, display name, user id          | frames + relay log (60 s)             | pii      | admitted Members of the same board only; never persisted                                    |
