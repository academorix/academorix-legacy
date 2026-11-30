# studio-sync — agent notes

- No database here: the document belongs to studio (`board_documents`). Never write studio's
  tables; persist through `studio.saveStudioBoardDocument`, which merges.
- Load / persist only from inside the stream handler (the Member's AuthData rides along). Do
  not move persistence onto a bare timer: it would run without a request context.
- The board shape lives in `BOARD_SHAPE` (`@academorix/collaboration`); a board schema change
  that adds a collection must add it there too, or its edits are not shared.
- Ids of new elements must be unique per client in live mode (the console tags them) so two
  concurrent adds never collide on one key.
- Relayed `update` frames carry `from` (the sender's peer key, ADR 0039) so a client can name who
  changed an element its AI was drafting on ("Changed by <name>, check again"; an unknown key
  reads "someone else"). It is a connection key, never a user id.
- `aware` frames may carry an `ai` part (ADR 0039): the Member's AI cursor in board metres and
  the ids of the elements it drafts on (≤ 50). Editors only, and only while
  `ai.studio.liveParticipant` is on for that Member (read once per connection, as the Member);
  otherwise it is dropped. Same 30 frames/s limit as the cursor; never persisted, never a draft.
- Keep limits in `@academorix/collaboration` (`rules.ts`) so client and server agree.

## PII

| Data                                              | Where                                 | Class    | Notes                                                                                       |
| ------------------------------------------------- | ------------------------------------- | -------- | ------------------------------------------------------------------------------------------- |
| Board content (athlete ids on tokens, labels, coach notes) | memory per instance; relay log (60 s) | pii      | same audience as the board (studio's read check); persisted only by studio                 |
| Cursor, selection, display name, user id          | frames + relay log (60 s)             | pii      | admitted Members of the same board only; never persisted                                    |
| AI cursor + drafting element ids (`aware.ai`), sender peer key (`update.from`) | frames + relay log (60 s) | internal | admitted Members of the same board only; ids and metres, never a draft's content; never persisted |
