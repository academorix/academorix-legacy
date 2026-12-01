# Tenant erasure policy

Status: owner-approved 2026-10-15 (BACKLOG 2.6). Implementation complete: `services/platform/tenancy/erasure.ts` (`closing`, the hourly sweep that publishes `due`, and the `erasing` → `erased` flip once every service has reported); every service's `erasure.ts` handler (through `services/lib/tenant-erasure.ts`, each reporting `tenancy.tenant-erasure-handled` v1; statutory carve-outs below); the retention settings (`retention.financial.years` default and minimum 5, `retention.safeguarding.yearsAfterClose`, `retention.audit.years` in tenancy's `settings.ts`; the VAT period is commerce's `tax.vat.period`); the console Close academy card under Settings → Data & privacy (`GET /tenancy/close` reads the state, including `erased`); the fresh-2FA step-up on the owner path (`services/lib/step-up.ts`); and the daily carve-out retention sweeps (`retention.ts` in commerce, finance, safety and audit).

An academy (tenant) is the isolation boundary. Closing it removes its data in a defined order, with a grace period, an audit trail and statutory carve-outs.

## Who can start it

| Initiator | Requirement |
| --- | --- |
| Academy owner | `settings.ownership.transfer` (owner only), a fresh second factor (proved in the last 10 minutes: a sign-in with TOTP, a backup code or a passkey, or `POST /identity/me/step-up` with an authenticator or backup code; `services/lib/step-up.ts`), and the academy name typed exactly. The code emailed to the member's own address (`POST /identity/me/step-up/code`, board EditorStepUp) is NOT accepted for closing the academy (recorded 17 Nov 2026, check finding): it confirms only the site editor's steps (take the site offline, back to the classic site, revoke a widget key). Closing needs a factor from an authenticator app, a backup code or a passkey; a member with none is refused with `step_up_authenticator_required` ("turn on an authenticator app or a passkey first"). An operator never confirms by email either. No ownership-transfer endpoint exists yet: when one is built it must call `requireFreshStrongSecondFactor` as closing does. |
| Platform operator | On the support roster with the `support` capability, a fresh second factor, a written reason and the academy name typed exactly (`POST /support/operator/tenants/:id/erasure`, `services/platform/support/erasure-ops.ts`); written to the operator trail and audited as `tenant.closure_requested`. `GET` on the same path shows the state, the dates and which services have reported. An operator-started closure can be taken back by an operator only before `erase_after` (`POST …/erasure/cancel`: the `support` capability, a fresh second factor and a reason; on the trail and audited as `tenant.closure_cancelled`; after `erase_after`, or for the owner's own closure, `failed_precondition`). Once the academy is `erased`, `GET …/erasure/confirmation` gives the operator a five-minute link to the certificate of erasure below, the written deletion confirmation an academy may ask for (on the trail as `erasure_certificate.downloaded`). The Ops screen is `/tenants/:id/erasure` (ACA-2110). |

### Exit at the end of an agreement (pilot agreement v1.3 clause 9.3, ACA-2110)

When an academy's agreement ends and it does not continue, the operator starts erasure with `endedAt`, the day the agreement ended. Clause 9.3 promises deletion, backups included, within 90 days of that day. Tenancy then brings `erase_after` forward to at most 60 days after `endedAt` (`exitEraseAfter`), leaving 30 days for every service's run and for backups to roll off (14-day point-in-time recovery), never later than the usual 30-day grace and never sooner than one day from the request (the owner can still cancel a mistaken one). The answer shows the 90-day deadline. Files' objects (private and public buckets, derived variants, video-job outputs) are removed first by `services/platform/files/erasure.ts`, as for any erasure.

### After a trial expires (Legal v2.2 T09 and T11)

The approved Legal & Compliance Framework v2.2 sets the end of service after termination or trial
expiry: days 1–30 restricted read-only access and export; days 31–90 restricted archive; active data
deleted by the end of day 90; an earlier deletion request honoured; restored backups respect the
deletion. For an expired trial the trial sweep runs it (`@academorix/domain` end-of-service.ts,
`services/platform/tenancy/plans.ts` `trialSweep`), from the day an operator sets
`legal.endOfService.from` (the v2.2 effective date; empty by default, and nothing is deleted while
it is): an academy whose trial ended earlier counts from that day.

| When (from the trial's end) | What happens |
| --- | --- |
| −7 days, −1 day | Notice: the trial ends in N days; no charge without a chosen plan |
| Day 0 | Plan written `read_only` (never a paid plan); notice: read-only, export until day 30, deletion date |
| Day 30 | Archived: a `trial_expiry` closure (`closing`, read-only, not cancellable; choosing a plan restores it); notice |
| Days 60, 83, 89 | Notice: the data is deleted on the date, N days left |
| End of day 90 less 12 h | `erase_after`: the erasure sweep starts erasure below; done inside day 90 |
| Completion | The certificate of erasure is mailed to the owner recorded at closing |

The owner closing an archived academy (Settings → Close academy) is an earlier deletion request:
`erase_after` moves to a day later. An owner's own closure of a live academy keeps the 30-day grace
below (export stays available, then erasure: an earlier deletion than day 90, at the owner's
request); an operator's exit closure keeps the clause 9.3 deadline.

### Restored backups (T09)

When `due` is published, tenancy first writes a tombstone for the academy to the private
`care-files` bucket, outside every academy's prefix (`erasure-tombstones/<tenant uuid>.json`: the
tenant id, the closing and erasure-start times, the source; no name or person;
`services/platform/files/erasure-tombstones.ts`). A database restored from a backup taken before
the erasure does not roll it back. The daily `tenancy-erasure-tombstone-sweep` compares each
tombstone with the academy's row: a row that is live again goes straight back to `erasing`, `due`
is published again under its own key and every service erases what the restore brought back
(audited `tenant.erasure_replayed`). A tombstone is removed 120 days after the academy was erased,
when no backup older than the erasure can remain (`services/lib/erasure-tombstones.ts`).

## Lifecycle

1. **`closing` (30-day grace).** Read-only (the same refusal as an ended trial), cancellable by the owner (`POST /tenancy/close/cancel`), data export stays available. Event `tenancy.tenant-erasure-requested` v1 `requested`; `cancelled` if reversed.
2. **`erasing`** (after `erase_after`). The hourly `tenancy-erasure-sweep` moves the academy to `erasing` (still read-only, no longer cancellable) and publishes `due` on the same event. Each service handles `due` for its own data (`services/lib/tenant-erasure.ts`) and then reports `tenancy.tenant-erasure-handled` v1 (counts and carve-out table names only):

| Data | Action |
| --- | --- |
| Operational and personal data (people, schedules, attendance, messages, files, devices, settings) | Hard-delete. |
| Financial records (invoices, payments, ledger) | Anonymise personal fields; keep each record for **five years from the end of the VAT period it belongs to** (owner decision P-7, 2026-11-10; not from when erasure began). |
| Safeguarding records | Keep sealed (DSL access only) **until the child turns 25 or 7 years after the case closes, whichever is later**. |
| Audit log | Kept, then purged after `retention.audit.years` (see the sweeps below). |
| Figentra ID persons | Survive; only the tenant link is removed. |
| Organisation website hub (`org_site_hubs`) and the hub's own domains (`custom_domains` with purpose `hub`) | Kept for the organisation when another of its academies is `active`: handed to that academy (see below). Otherwise hard-deleted with the academy. |
| Backups | Roll off on their normal cycle. |

### The organisation's website hub (sites revamp follow-up 37)

An organisation's hub belongs to the organisation, not to the academy that saved it last, even though
its rows carry that academy's `tenant_id`. On `due`, before the generic delete, tenancy runs
`keepOrganisationHub` (`services/platform/tenancy/src/modules/erasure/listeners/erasure-handlers.listener.ts`):

- **Heir.** Another academy of the same organisation whose status is `active`, the first by address.
  An academy that is `closing` or later is never the heir. The heir is checked again under a share lock
  in the transaction that writes the hub rows; if it is no longer active, nothing moves.
- **Hub row.** The erased academy is taken off the hub's list of academies and the row is stamped with
  the heir.
- **Hub domains.** Each hub domain row moves to the heir in one transaction, with its routing entry.
  The name of the member who added it (`created_by_name`) is cleared on the move; the user id stays
  and reads as "added by a former member". If the heir already holds a row for the same host name, a
  verified hub row replaces it and a pending hub row is dropped.
- **Record.** One audit line in the heir's log, `org_site_hub.kept_after_erasure`, with ids and counts
  only (hubs unlisted, domains moved), never a name or an address.
- **No heir.** The organisation has nothing left to keep: the hub and its domains are hard-deleted with
  the academy by the generic erasure.

The receipt tenancy reports still names `business_entities` and `agreement_acceptances` as its only
retained tables: the hub is not retained by the erased academy, it changes owner.

## Retention is an academy setting

Periods are set in the console (Settings → Data & privacy). Platform defaults above are floors (financial records: five years after the end of their VAT period): an academy may lengthen a period but never shorten it below the statutory minimum.

3. **`erased`.** Tenancy records a receipt per service (`tenant_erasure_receipts`, against the list in `erasure-services.ts`). When every service has reported, the tenant row flips `erasing` → `erased` (audited as `tenant.erased`, idempotent on redelivery; the hourly sweep also finishes an academy whose receipts are all in). `GET /tenancy/close` reports `erased`. The carve-outs below stay until their periods end.

   **Files are confirmed gone first (C-12).** An academy reaches `erased` only after its stored files are confirmed gone from both buckets: the files service removes every object of the academy (each file's keys, then whatever is left under the academy's own prefix, except the certificate of erasure below) and reports its receipt only when the final listing is empty. A failed deletion keeps the academy `erasing`; the event is retried, and an operator sees it (`apps/academorix/docs/src/internal/runbooks/file-cleanup.md`). A deletion that fails outside erasure is retried by the hourly cleanup sweep until it succeeds.

## Certificate of erasure (ACA-854)

Once an academy is `erased`, tenancy issues one **certificate of erasure**: a factual PDF that states the academy name,
the stage dates (closing started, erasure started, erasure completed), each service's receipt date and the carve-outs that
remain (service and table names, with their retention periods). It holds **no personal data** (no name, email or
person, user or athlete id) and **no warranty or legal-attestation wording**: it records what the system did.

| Topic | Rule |
| --- | --- |
| Owner | The user who held the owner role when closing started (`tenants.closure_owner_user_id`, recorded by `POST /tenancy/close`; for an operator closure, the holder of `settings.ownership.transfer` then). Every read is checked against this id, not against a grant: the academy's grants are erased with it. |
| Making | `erasure-certificate-model.ts` (the content, pure and tested) and `erasure-certificate-pdf.tsx`; issued right after the `erasing` → `erased` flip, or by the daily sweep when that run was lost. Idempotent: one certificate per academy (tenant row + files' `erasure_certificates` table). |
| Storage | Through platform/files (`storeErasureCertificate`): the private `care-files` bucket, signed URLs only. Its row is in `erasure_certificates` (RLS ENABLE + FORCE), a table files' own tenant erasure keeps, so a redelivered `due` can't remove it. |
| Reading | `GET /tenancy/close` answers the receipts (`erasing` / `erased`) and, to the recorded owner only, the certificate's file id and issue date. `GET /tenancy/close/certificate` gives that owner a five-minute link; anyone else gets `not_found`. The console shows both under Settings → Data & privacy → Close academy. |
| Email | `tenancy.erasure-certificate-issued` v1 (ids and dates only) → identity mails the recorded owner a **seven-day signed link**, never an attachment, from Academorix (`event-notice` kind `erasure_certificate_issued`). An anonymised address is never mailed. |
| Audit | `erasure_certificate.issued` (once) and `erasure_certificate.deleted`, system actor, on the academy's own (kept) audit chain. |
| Retention | Kept for the academy's `retention.audit.years` snapshotted when erasure began (never below 7), counted from `erased_at`. The daily `tenancy-erasure-certificate-sweep` then deletes the file and its row and records `erasure_certificate_deleted_at`; it is never issued again. |

## Carve-out retention sweeps

Each runs daily, only for an academy in `erasing` / `erased`, inside `withTenant` with an explicit `tenant_id` predicate; it logs counts only and is idempotent. The academy's own settings are erased with it, so tenancy snapshots the three retention periods and the academy's VAT period (`tax.vat.period`) on the tenant row when `due` is published (never below the floors; migration 34) and serves them to the sweeps (`POST /internal/tenancy/erasure/retention-targets`).

| Carve-out | Sweep | Rule |
| --- | --- | --- |
| Ledger (`ledger_entries`, `credit_allocations`, `ledger_transactions`), `zatca_submissions`, anonymised invoices, orders, refunds and the rest | `commerce-retention-sweep` | Each record is deleted once `retention.financial.years` (default and minimum 5) have passed since the end of the VAT period its own date falls in (`services/lib/vat-period.ts`; the date is `at` for the ledger, `issued_on` for invoices, the created / requested / opened time for the rest, and entries and allocations follow their transaction). VAT periods are UAE calendar quarters unless the academy's `tax.vat.period` is `monthly`. Not counted from when erasure began: an old record goes while a recent one stays. A record whose related rows are still inside their period is blocked by its foreign key and goes on a later day. The append-only triggers admit the delete only with the transaction-local `app.retention_purge` flag for that tenant (commerce migration 31); the erasure path (`app.erasing`) still cannot touch the ledger. |
| Anonymised expenses, pay runs and payslips, pay profiles | `finance-retention-sweep` | Same rule: expenses by `incurred_on`, pay runs by `period_end`, pay profiles by `ends_on` (else last update). |
| Sealed safeguarding cases | `safety-retention-sweep` | A case is deleted when it closed at least `retention.safeguarding.yearsAfterClose` (default 7) ago AND the child is 25 or older (the date of birth is copied onto the case before the athlete rows are erased). A case that never closed is kept. |
| Audit log | `audit-retention-sweep` | Events older than `retention.audit.years` (default 7). Only the oldest contiguous prefix of the hash chain goes, and the head records the cut (`anchor_seq`, `anchor_hash`, audit migration 2), so the remaining chain still verifies from that anchor. The delete is admitted only with the transaction-local `app.audit_purge` flag for that tenant. |
