# Tenant erasure policy

Status: owner-approved 2026-10-15 (BACKLOG 2.6). Implementation: slices 1–3 shipped (`services/platform/tenancy/erasure.ts`: `closing`, and the hourly sweep that publishes `due`; `services/platform/settings/erasure.ts`: the first per-service handler); every service's handler shipped (each service's `erasure.ts` subscribes to `due` through `services/lib/tenant-erasure.ts`; statutory carve-outs below), plus the retention settings (`retention.financial.years`, `retention.safeguarding.yearsAfterClose`, `retention.audit.years` in tenancy's `settings.ts`). The owner closes, follows and cancels a closure in the console under Settings → Data & privacy → Close academy (`GET /tenancy/close` reads the state). Still open: the fresh-2FA step-up on the owner path (no step-up primitive exists yet), the final `erasing` → `erased` flip of the tenant row, and the retention sweeps that purge the carve-outs (ledger, safeguarding, audit) once their periods end.

An academy (tenant) is the isolation boundary. Closing it removes its data in a defined order, with a grace period, an audit trail and statutory carve-outs.

## Who can start it

| Initiator | Requirement |
| --- | --- |
| Academy owner | `settings.ownership.transfer` (owner only), a fresh second factor (proved in the last 10 minutes: a sign-in with TOTP, a backup code or a passkey, or `POST /identity/me/step-up` with an authenticator or backup code; `services/lib/step-up.ts`), and the academy name typed exactly. |
| Platform operator | On the support roster, a written reason; audited. |

## Lifecycle

1. **`closing` (30-day grace).** Read-only (the same refusal as an ended trial), cancellable by the owner (`POST /tenancy/close/cancel`), data export stays available. Event `tenancy.tenant-erasure-requested` v1 `requested`; `cancelled` if reversed.
2. **`erasing`** (after `erase_after`). The hourly `tenancy-erasure-sweep` moves the academy to `erasing` (still read-only, no longer cancellable) and publishes `due` on the same event. Each service handles `due` for its own data (per-service handlers are later slices):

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

Open work: `REMAINING-TASKS.md` row 7.10.
