# activity

Record identity and collaboration for every record type (spec 056 §14, §16; decisions D8, D10).
A record is `type + public id` (`athlete` + `ath_…`); this service never reads the record
itself — the owning screen decides who opens it. Record types and display-id codes live in
`@academorix/domain` (`RECORD_TYPES`): athlete `ATH`, team `TEM`, session `SES`, document
`DOC`, invoice `INV`, order `ORD`, staff (and coaches) `STF`, season `SEA`, board `BRD`,
guardian `GRD`. A guardian has no record row of their own: the guardian record is their user id
(`usr_…`), so any `usr_…` id is numbered `GRD-…` here — the console's Guardian 360 (12.28) is
the only screen that shows it, and opening it is still the owning screen's call.

| Endpoint                                               | Contract method          | Who                 |
| ------------------------------------------------------ | ------------------------ | ------------------- |
| `PUT /records/refs`                                    | `recordRefs`             | `console.access`    |
| `GET /records/refs/:displayId`                         | `resolveRecordRef`       | `console.access`    |
| `GET /records/qr-tokens?publicId=`                     | `recordQrTokens`         | `console.workspace` |
| `POST /records/qr-tokens`                              | `issueRecordQr`          | `console.workspace` |
| `PUT /records/qr-tokens/:id/revoke`                    | `revokeRecordQr`         | `console.workspace` |
| `POST /records/qr-resolve`                             | `resolveRecordQr`        | `console.access`    |
| `POST /internal/records/refs/lookup` (internal)        | `lookupRecordRefs`       | owner services (people: athlete import + list search) — lookup only, never assigns |
| `GET /activity/records/:entityType/:entityId`          | `recordActivity`         | `console.workspace` at the root; a `board` also its readers (studio) |
| `POST /activity/records/:entityType/:entityId/comments`| `addActivityComment`     | same as reading the thread; `anchor` on top-level board comments |
| `PATCH /activity/comments/:id`                         | `editActivityComment`    | the author          |
| `PUT /activity/comments/:id/state`                     | `setActivityCommentState`| see below           |
| `PUT /activity/comments/:id/reactions`                 | `setActivityReaction`    | `console.workspace` |
| `GET /activity/mentionable?entityType=&entityId=`      | `activityMentionable`    | `console.workspace`; with a board, its readers too |

- **Display ids** (`ATH-000123`): a per-tenant, per-type sequence, assigned the first time a
  record is shown (an advisory lock per tenant × type keeps it gap-free), never reused. Another
  academy numbers the same id in its own sequence. **Reads that assign:** `GET /records/qr-tokens` and
  `GET /activity/records/…` call `ensureRefs`, which inserts the record's `record_refs` row on
  first sight (and takes the advisory lock). That is a deliberate write on a GET: the result is
  deterministic (a record keeps its number), it carries no personal data, it is not audited and
  needs no Idempotency-Key, and it runs even for read-only (suspended) tenants — a display id is
  identity, not tenant data the suspension protects.
- **Activity readers** hold `console.workspace` at the academy root. A branch-limited grant is
  refused: this service never reads the record, so it can't tell which branch it sits in.
  **Board threads (X.76)** are the exception the owner makes possible: for `board`, studio's
  `studioRecordAccess` answers per record, so the team's coaches read and comment on their own
  boards (families and other teams' coaches are refused). Studio's answer decides for root
  readers too, so a board id this academy doesn't have is refused, not an empty thread. Top-level board comments may carry an
  `anchor` — `{ elementId | null, x, y }` in board metres (`2_comment_anchor.up.sql`) — and take
  no attachments (files serves them to `console.workspace` only). Mentions on a board resolve
  against the workspace plus the Coach Studio users studio says can read it
  (`studioRecordReaders`, which checks each candidate's own grants from iam).
- **QR tokens**: `<rqr id>.<HMAC>` keyed by the application secret `RecordQrSigningKey` (set by
  a human per environment; local / test use a fixed development key). No record id, no personal
  data; revocable; a token resolves only inside the academy that issued it.
- **Comments**: one level of replies; mentions written `@[Name](usr_…)` and kept only for
  members holding `console.workspace` (they get an in-app notice naming the author and the
  display id — never the body); up to 5 attachments uploaded with purpose
  `activity_attachment` (files reads them for `console.workspace`); reactions from a fixed set
  (`ACTIVITY_REACTIONS`). Edit: the author. Delete (soft — the body, mentions and attachments are cleared and the files removed): the author or
  an owner / admin (`settings.tenant.edit`). Resolve / reopen / pin / unpin: anyone who reads.
- Audited (`comment.*`, `record_qr.*`) with ids and counts only; the audit target's `parent` is
  the record, so the record's history shows them. Reactions are not audited.
- Writes take an `Idempotency-Key`; setting a reaction and assigning display ids are idempotent
  by nature.
- Tables: `activity_comments`, `activity_reactions`, `record_refs`, `record_qr_tokens` —
  tenant-owned, RLS ENABLE + FORCE.

```bash
encore test activity/
```
