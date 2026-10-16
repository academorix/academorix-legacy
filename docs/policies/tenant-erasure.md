# Tenant erasure policy

Status: owner-approved 2026-10-15 (REMAINING-TASKS 2.6). Implemented: `services/platform/tenancy`
(`erasure.ts`, `erasure-run.ts`), `services/lib/tenant-erasure.ts` and one `tenant-erasure.ts`
handler in every service with a database. Decision record: [ADR 0018](../adr/0018-tenant-erasure.md).

An academy (tenant) is the isolation boundary. Closing it removes its data in a defined order,
after a grace period, with an audit trail and statutory carve-outs. This policy covers closing a
whole academy; a person deleting their own account (Apple rule) and a data subject access request
(DSAR export) are separate and already in place (`identity/account-deletion.ts`,
`people/data-export.ts`).

## Who can start it

| Initiator         | Requirement                                                                                                                                                                                                                            |
| ----------------- | -------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------- |
| Academy owner     | Settings → Data & privacy → Close this academy. The owner permission (`settings.ownership.transfer`), never under support access; a **fresh second factor** — a code from their authenticator app verified on this session in the last 10 minutes (`POST /identity/me/step-up`); and the academy's name typed exactly (case and extra spaces ignored). Audited as `tenant.closure_requested`. |
| Platform operator | Operator Console → Academies → Close academy. The Operator Flag, a second factor on the operator's sign-in, the `support` roster capability and a **written reason**; audited in the academy's log with the operator as actor. The owner sees the reason. |

## Lifecycle

1. **`closing` — 30-day grace.** Every write is refused ("This academy is closing, so it is
   read-only…", field `tenant_status`); reads keep working and so do exports (the DSAR export,
   report runs and CSV exports). Renewal of the Academorix subscription stops at the end of the
   paid period. Every staff member sees a banner with the date erasure starts. The closure can be
   cancelled by whoever started it: the owner for an owner closure, support for a support closure.
   Event `tenancy.tenant-erasure-requested` v1 `requested`, or `cancelled`.
2. **`erasing`.** When the grace period ends the hourly sweep snapshots the academy's retention
   settings, locks the academy (nobody can enter it, whatever memberships remain) and publishes
   `due`. Every service erases its own data — after re-checking with tenancy, inside the tenant's
   RLS context — and reports counts and table names (never content) back. A service that has
   not reported gets `due` again daily.
3. **`erased`.** Once every service has reported, the academy's registry row becomes a
   tombstone: its name and slug are anonymised (the slug is free again), its id, account,
   country and closure facts stay.
4. **Retention purges.** Kept records are deleted when their period ends: tenancy sends `purge`
   to the service on the date it reported, until nothing is left.

## What happens to each kind of data

| Data                                                                                                                                                                  | Action                                                                                                                                                                                                                                                 |
| --------------------------------------------------------------------------------------------------------------------------------------------------------------------- | ------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------ |
| Operational and personal data: people, guardians, schedules, attendance, medical records, consents, signatures, devices, settings, CRM, marketing, wearables, files and their stored objects | Hard-deleted.                                                                                                                                                                                                                       |
| Financial records: invoices, orders, refunds, credit / debit notes, wallet credit, the ledger, ZATCA submissions, expenses, pay runs, ledger postings, expense receipts, the issuing business entity | Anonymised (payer, athlete and staff links removed; person ledger accounts pseudonymised so balances still add up; free-text notes cleared) and kept for **`financialYears` (default and floor 10) after the end of the year erasure started** — that covers every VAT period of the year (Bahrain NBR since 2024; Saudi ZATCA is 6). Issued tax documents stay exactly as issued. Then deleted. |
| Safeguarding cases                                                                                                                                                    | Sealed: closed as of the erasure if still open, the child's name and date of birth copied into the case, extra readers removed, the DSL-only policy kept. Kept **until the child turns `safeguardingAge` (default and floor 25) or `safeguardingYearsAfterClose` (default and floor 7) years after the case closed, whichever is later**; an unknown date of birth counts from the erasure. Then deleted. |
| Messages                                                                                                                                                              | Safeguarding evidence with their own retention (7 years when a minor is on the thread, 2 otherwise): messages already past it are deleted at erasure, the rest stay sealed with their threads until their date.                                    |
| Audit log                                                                                                                                                             | Kept sealed and purged event by event after the latest of its own retention class, `auditYears` (default and floor 3) and, for financial events, `financialYears`.                                                                                  |
| Figentra ID persons (sign-in accounts, global person records)                                                                                                         | Survive; only the link to the academy (memberships, grants, person links) is removed.                                                                                                                                                                |
| Support records of sessions inside the academy                                                                                                                        | Deleted with the academy; the operator roster stays.                                                                                                                                                                                                  |
| Backups                                                                                                                                                               | Not rewritten: they roll off on their normal cycle (point-in-time recovery window of the managed database).                                                                                                                                         |

## Retention is an academy setting

Periods are academy settings in the console (Settings → Data & privacy → Retention after
closure): `privacy.retention.financialYears`, `privacy.retention.safeguardingAge`,
`privacy.retention.safeguardingYearsAfterClose`, `privacy.retention.auditYears`. The platform
defaults above are floors: an academy may lengthen a period but never shorten it below them (the
settings service refuses a lower value, and tenancy clamps the snapshot it takes when erasure
starts).

## Human steps that remain

- The backup roll-off period quoted to customers must match the production database's actual
  point-in-time-recovery window (set by whoever owns the Encore Cloud / AWS account). The actual value is recorded
  in `docs/runbooks/database-restore.md` §A; a restore also brings erased data back until erasure is re-run (§C step 4).
- The retention defaults follow the owner decision of 2026-10-15; a lawyer / DPO review of them
  per country before selling outside the UAE, Bahrain and Saudi Arabia is still an open owner item.
