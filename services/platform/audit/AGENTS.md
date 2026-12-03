# audit — agent notes

- Publish, never write: other services import only the `auditRecorded` Topic from
  `audit/events.ts` and publish from their own `audit-publish.ts`.
- Tenant, scope and actor on an event come from the publisher's AuthData.
- Redaction happens here, before a view leaves the service; clients never hold raw values
  they may not see.
- Never add an UPDATE path. Corrections are new events.

## AI activity view (ACA-2745)

- `ai-activity.ts` is a projection of the sealed AI facts (`assistant.*`, `oauth.*`, `ai_*`), never
  a second store: `GET /audit/ai-activity` (`audit.view`, within the reader's scopes),
  `POST /audit/ai-activity/export` (CSV, `audit.view`, audited as `ai_activity.exported` with the row
  count and filter words) and `GET /audit/ai-activity/mine` (any member; always the caller). All three
  sit behind `ai.policies` (off in production; an unreadable flag is off).
- A row is ids, words and counts only (`ai-activity-rules.ts` `aiActivityItem`): a tool only when it
  is shaped like a tool name, a code only when it is one word, numbers as counts, scopes as ids. Never
  a reason, a target label other than an outside app's own name, a free-text value, a child's id, a
  request id or a hash. Special-category words need `audit.reveal_special`.
- A new AI audit action goes into `AI_ACTIVITY_ACTIONS` (kind and channel source) or
  `AI_ACTIVITY_EXCLUDED` (with why); `ai-activity-rules.test.ts` fails otherwise. ACA-2718's
  `assistant.channel_linked`, `channel_link_moved` and `channel_stepped_up` (ai-foundation) join
  `channel_link` when that branch merges.

## PII

| Data                                        | Table                | Class                                                 | Notes                                                                                          |
| ------------------------------------------- | -------------------- | ----------------------------------------------------- | ---------------------------------------------------------------------------------------------- |
| Before / after values of changed fields     | `audit_events.event` | per field (`public` / `internal` / `pii` / `special`) | masked unless `audit.reveal_pii` / `audit.reveal_special`; reveals are audited                 |
| Actor name, target label (may name a child) | `audit_events.event` | pii; a medical target's label (card, profile, clearance, injury) and an incident's is special (ACA-4003, ACA-4009); safety now writes the neutral "Incident record" and keeps the kind in the special diff | readers with `audit.view`; a medical label is masked on every read (old rows too) unless `audit.reveal_special`, and the text search never matches it; no audit wire carries `hash` / `prevHash` / `contentDigest` or a head hash (ACA-4009: each would test a guess at a masked value; the chain status is ok / broken and a count, verified server-side; `wire-schema.test.ts` walks every audit response) |
| IP / user-agent                             | `audit_events.event` | —                                                     | only salted hashes; not collected yet (publishers send null until a pepper secret is declared); never on an audit wire (ACA-4009 h3: server-side abuse checks only) |
| Free-text reasons                           | `audit_events.event` | pii / special on special-category targets             | masked on safeguarding / medical targets                                                       |
| Guardian return readmissions (ACA-2769 k2): the event id, the invite id, the confirming / declining staff member's `usr_` id, the earlier end's category (removed / left / deprovisioned / account deleted) and the day | projection of `audit_events` (no table), `GET /audit/readmissions` (`readmissions.ts`) | pii (the category) | the safeguarding lead only: one of the DSL rota's keys (`safeguarding.cases.manage` / `messages.oversee`) on the event's node, never `audit.view` (owner / admin alone and front desk are refused); exactly `family_invite.readmission_confirmed` and `family_invite.readmission_declined`, built from an allow-list of fields (`readmissions-rule.ts`): no name, label, reason or scope; another academy's invite is `not_found` |
| AI activity rows (person id and name, outside app's name, channel, tool, codes, counts) | projection of `audit_events` (no table) | pii (names) | `audit.view` within the reader's scopes; a member's own rows to the member; special-category words need `audit.reveal_special`; CSV export audited (counts and filter words only) |
