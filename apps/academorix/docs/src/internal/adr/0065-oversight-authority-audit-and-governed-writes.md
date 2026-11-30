# 0065 — Authority audit and governed writes: the approvals engine, outside the tenant audit chain

- Status: Proposed
- Date: 2026-11-16
- Deciders: owner (to confirm; the four-eyes rule on named records and governed writes is in the DPIA draft and
  the spec); Claude (design)
- Builds on: `services/platform/audit` (a per-tenant, hash-chained, publish-only log), `packages/figentra/audit`
  (the typed action catalogue, redaction, chain)
- Related: ADR 0057 (the authority principal has no tenant; branch `claude/signin-realms-48f164`), ADR 0061 (named
  records and their three logs), ADR 0063 (`202` pending approval, `If-Match`), ADR 0066
- Detail: `apps/academorix/docs/src/internal/specs/oversight-api.md` sections 4 (AUDIT) and 9

## Context

Two things need a home before `services/oversight` exists.

**Audit.** The platform audit chain is per tenant: `audit_events.tenant_id uuid NOT NULL`,
`UNIQUE (tenant_id, seq)` (`audit/migrations/1_audit_log.up.sql`), `AuditEvent.tenantId` is required, other
services only publish the `auditRecorded` topic, and tenant, scope and actor come from the publisher's
`AuthData`. An official's `AuthData` has no tenant (ADR 0057), so an authority's own actions cannot enter that
chain. Yet the authority needs a log of what its officials did (the audit screens and the auditor's workspace
read it), and an academy must still see who opened its records.

**Governed writes.** Enforcement steps, named-record approvals and standards changes should not take effect
when one official asks. The engine (spec section 9) exists in the fixture (`fixture/approvals.ts`, contract
`contracts/approvals.ts`), with 7 days of expiry and a state machine. The state machine is an exported pure module (`@academorix/oversight-api/approvals`, 17 Nov); the fixture keeps the store.

## Decision

1. **The authority's audit log is Oversight's own.** `services/oversight` keeps an append-only, hash-chained
   log keyed by authority id (`UNIQUE (authority_id, seq)`, no UPDATE path; corrections are new lines), under
   the second row-level-security dimension `app.authority_id` (row 21.7). It reuses the chain, redaction and
   verification code of `@academorix/audit` by generalising the chain's owner from a tenant to an owner id;
   without that change the service would need a second chain implementation (open question 1).
2. **Sign-in events are identity's log, not a copy.** Identity writes sign-in refusals, session endings by
   policy (`session.ended_by_policy`, reason `idle`, `absolute` or `method`), step-ups, passkeys, revocations
   (`session.revoked`), SSO and SCIM changes and authority member events (invited, joined, changed, removed) to the
   authority's security log, read by its administrators at `GET /authority/security-events` (`listSecurityEvents`,
   service identity; ids and words only). Oversight's own audit view stays for Oversight data actions and does not
   duplicate it (the demo draws both from one log). Academy-bound sign-in events stay in the academy's chain.
3. **What a line records: ids, actions and words only.** Kind (`opening`, `export`, `request`, `inspection`,
   `sign_in`, `system`, `settings`, `decision`, `enforcement`, `answer`, `read`, `refused`, `granted`), the actor
   (official with role, an academy's adult, or the system), a catalogue sentence, the academy (`one`, `all`,
   `hidden`), a reference already masked. Never a child's name, a typed reason, a case's words, a note's text
   or a name; a safeguarding line has `academy: hidden` and no reference. A masked value stays masked for every
   role, the auditor included. Reading the log and exporting it are lines of the log. The auditor's window is
   enforced by the server. Retention proposed 7 years (DPIA, to confirm).
4. **Exports are logged.** `requestExport` writes the exports log (one log, `listReportExports`) and an audit
   line (`exported_report`); a download, a cancel and a sensitive export (step-up `export_sensitive`) are lines
   too. The file lives 24 hours, the log line 7 years.
5. **The academy still sees openings of its records.** Opening a named record writes three logs: the
   authority's, the academy's own audit (a `record.viewed`-class line) and the family's access log
   (`services/care/safety` `access_log`; for an adult the adult's own). The two outside lines are published to
   those services by `services/oversight` through a system context bound to that one academy (the pattern of
   ADR 0030's organization grant sync), never by giving an authority principal a tenant. The audit service
   stays publish-only.
6. **The approvals engine** (spec 9). A governed write (`issueCaseStep` notice, warning, fine, measure,
   suspension and close; `approveRequest`; `saveStandardChange`; `requestPackPublication`) checks everything
   it checks today and then does not apply: it answers `202` with `{ outcome: "pending_approval", approvalId }`
   (ADR 0063); the same `Idempotency-Key` replays the same `202`; one approval waits on a record at a time. The
   first step is whoever asks; later steps are decided in order by officials who fill them (role,
   `appeals_committee`, `second_approver`) and have the record in reach. **Two different people at least:** the
   asker decides nothing and nobody decides two steps (`same_approver`). The action is **applied exactly once**,
   by the decision that approves the last step and inside that call, with the original asker as actor and the
   checks run again on the record as it is then (a record that moved on is `not_applied` with a reason). A
   decline (reason 20 to 500 characters), a withdrawal by the asker and **expiry after seven days** end it;
   every decision carries the approval's `revision` (`If-Match`, stale is `aborted`). An added chain replaces the
   built-in one for its action; governing is on in production. `decideApproval` needs step-up (`approval`).
7. **Audit lines of the engine:** `approval_requested`, `approval_step_approved`, `approval_applied`,
   `approval_not_applied`, `approval_declined`, `approval_withdrawn`, `approval_expired`, with the approval id
   as reference and the governed action as a parameter, and no name, reason or case words.
8. **Where the code lives.** The state machine is a pure module, `@academorix/oversight-api/approvals`, that the fixture
   and the service both import, as `./privacy` is (ADR 0061, ADR 0010); done on 17 Nov.

## Consequences

- Two audit stores exist: tenant chains (audit service) and authority chains (Oversight). A person who is a
  coach and an official has lines in both, never merged.
- The mirror lines in academies need a system-context publisher and an allow-listed purpose; its design is
  part of row 21.7 and needs the audit and safety owners' review.
- Erasing an official keeps their audit lines' ids; whether the name in a line is cleared is a DPIA question.
- The service imports the engine instead of re-writing it (point 8); the real store and the apply of each governed action
  are the service's to build.

## Alternatives considered

- **Give authority events a tenant** (a pseudo-tenant per authority). Rejected: every tenant policy, cache key
  and `can()` would then treat an authority as an academy (ADR 0057).
- **Put authority lines in the audit service with a nullable tenant.** Rejected: breaks the chain's key and its
  isolation test, and the service's publish-only rule.
- **One log, authority and tenant events together.** Rejected: an academy must not read the authority's
  internal lines, nor the reverse.
- **Approvals by each call on its own** (today's four-eyes rule per call). Rejected: no single place for
  expiry, replay and apply-once.

## Revival trigger

The audit service gains an owner key other than tenant; a second product with a non-tenant principal.

## Open questions

1. Generalise `@academorix/audit` (`tenantId` to an owner id) or accept a copy of the chain code? (Recommended: generalise.)
2. Is 7 years the retention for authority lines, and does an official's name stay in a line after erasure?
3. Seven days for expiry is the spec's number (section 9.3); confirm it for every governed action.
