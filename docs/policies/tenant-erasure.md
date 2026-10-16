# Tenant erasure policy

Status: owner-approved 2026-10-15 (BACKLOG 2.6). Implementation: slice 1 shipped (`services/platform/tenancy/erasure.ts`) plus the `due` sweep; per-service handlers follow.

An academy (tenant) is the isolation boundary. Closing it removes its data in a defined order, with a grace period, an audit trail and statutory carve-outs.

## Who can start it

| Initiator | Requirement |
| --- | --- |
| Academy owner | `settings.ownership.transfer` (owner only), a fresh second factor (planned; no step-up primitive exists yet), and the academy name typed exactly. |
| Platform operator | On the support roster, a written reason; audited. |

## Lifecycle

1. **`closing` (30-day grace).** Read-only (the same refusal as an ended trial), cancellable by the owner (`POST /tenancy/close/cancel`), data export stays available. Event `tenancy.tenant-erasure-requested` v1 `requested`; `cancelled` if reversed. A 6-hourly sweep (`tenancy-closure-sweep`) publishes `due` once `erase_after` has passed and marks the academy `erasing`; per-service handlers act only on `due`.
2. **Erasure** (after `erase_after`, a later slice). Each service handles the event for its own data:

| Data | Action |
| --- | --- |
| Operational and personal data (people, schedules, attendance, messages, files, devices, settings) | Hard-delete. |
| Financial records (invoices, payments, ledger) | Anonymise personal fields; keep for the statutory period, default **10 years** after the VAT period (Bahrain NBR since 2024; Saudi ZATCA is 6). |
| Safeguarding records | Keep sealed (DSL access only) **until the child turns 25 or 7 years after the case closes, whichever is later**. |
| Audit log | Purge after its own retention. |
| Figentra ID persons | Survive; only the tenant link is removed. |
| Backups | Roll off on their normal cycle. |

## Retention is an academy setting

Periods are set in the console (Settings → Data & privacy). Platform defaults above are floors: an academy may lengthen a period but never shorten it below the statutory minimum.

## Remaining slices

Fresh-2FA step-up for the owner path; console UI (Settings → Data & privacy); per-service erasure handlers (acting on `due`); retention settings.
