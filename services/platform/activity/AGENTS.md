# activity — agent notes

- A record is `type + public id`. Never read another service's tables.
- Record types come from `RECORD_TYPES` (`@academorix/domain`). Never add a medical,
  safeguarding or incident type — those records have their own restricted access rules.
- A comment body never goes into the audit log, a log line, an event or a notification.
- The QR signing key is `secret("RecordQrSigningKey")`; a human sets the value. Never write it.
  `secrets.ts` falls back to a fixed development key **only** when the environment is local or
  test, and throws anywhere else. That key signs nothing real; never copy the pattern for a real
  credential (a provider key, a webhook secret) — those have no fallback at all.
- Activity readers need `console.workspace` **at the academy root**: this service can't see which
  branch a record sits in, so a branch-limited grant is refused rather than reaching another
  branch's threads. Lift it only with a per-record read check from the owning service — today
  only `board` (`OWNER_CHECKED` in `comments.ts`, studio's `studioRecordAccess`). Owner-checked
  threads take no attachments (files serves them by purpose to `console.workspace` only).
- An `anchor` (board pin) is ids and numbers only; never put a label or a name in it.
- Deleting a comment clears its body, mentions and attachments and removes the attached files
  (`files.removeOwnedFiles`).

## Generated files

- The service is declared in `service.declaration.ts` (literals only; the generator reads it, never runs it).
  `node tools/scripts/gen-service.mjs platform/activity` writes `encore.service.ts`, `db.ts`, `orm.ts`,
  `cache.ts`, `audit-publish.ts`, `support-recorder.ts`, `erasure.ts` and `api.ts`; `--check` exits 1 when one is
  stale, missing or edited by hand. **Never edit those eight files**: change the declaration and run the command.
- Four endpoints are generated (`resolveRecordRef`, `recordQrTokens`, `issueRecordQr`, `revokeRecordQr`); their
  plain functions are in `record-handlers.ts`. The rest are written by hand in `comments.ts`, `records.ts`,
  `app-sessions.ts` and the `demo-*.ts` files, each listed under `handWritten` with the reason. The six comment
  endpoints stay by hand because their read right is per record (a board asks studio), not one permission key.
- `wire.ts` holds the wire types; `api.ts` is only the generated endpoints, so a type or a helper never goes there.
- The cursor of the thread read (base64url of `isoDate|id`, `encodeCursor` in `comments.ts`) is a wire format: never change it.

## PII

| Data                                         | Table                 | Class    | Notes                                                                  |
| -------------------------------------------- | --------------------- | -------- | ---------------------------------------------------------------------- |
| Comment body (may name a child or a parent)  | `activity_comments`   | personal | `console.workspace` (academy root) readers; on a `board`, also whoever studio says can read that board (its team's coaches); a `guardian` thread (12.28, keyed by the guardian's user id) is staff-only like every other type — the guardian never reads it; cleared on delete; never logged or audited |
| Author / mentioned names + user ids          | `activity_comments`   | personal | display names as signed in                                             |
| Attachment metadata (file id, name, type)    | `activity_comments`   | personal | the bytes stay in files (private bucket, signed URLs)                  |
| App sessions (member id, surface, UTC day, first / last seen, ping count) — row 2.20 | `app_sessions` | internal | written by `POST /activity/app-ping` from the session (never the body); no IP, device or screen; a member's own rows older than 400 days are pruned on their next ping; reports read only the distinct active members in two windows (`/internal/activity/reports/app-active`) and publish a rate, never a person |
| Board comment pin (element id, x, y)          | `activity_comments.anchor` | internal | no personal data; board threads are also read by the board's coaches (studio's read check) |
| Reactions (user id × emoji)                  | `activity_reactions`  | internal |                                                                        |
| Display ids (record id ↔ sequence number)     | `record_refs`         | internal | no personal data                                                       |
| QR tokens (issuer name, record id)           | `record_qr_tokens`    | internal | the token itself carries neither                                       |
