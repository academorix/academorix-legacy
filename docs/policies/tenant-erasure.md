# Tenant erasure policy

Status: owner-approved 2026-10-15 (backlog 2.6). Defaults below are the recommended values; the
legal minimums are for the owner's accountant and safeguarding lead to confirm before launch.

## Who can start it

- The **academy owner**: Settings → Data & privacy → Close academy. Needs a sign-in that completed
  a second factor and the academy name typed exactly.
- A **platform operator**: from the Operator Console, with a written reason. Audited.

Nobody else, and never from request input alone: actor, tenant and role come from `AuthData`.

## The 30-day `closing` grace

Starting a closure sets the academy to `closing` and records `erase_after = now + 30 days`.

- The academy is **read-only** (reads and the data export keep working, writes are refused).
- The owner or an operator can **cancel** at any time before `erase_after`; the academy returns to
  `active`.
- The owner is reminded at day 7 and day 29 (later slice).

## What happens at `erase_after`

A daily sweep publishes the versioned event `tenancy.tenant-erasure-requested` (v1) once, then marks
the academy `erasing`. Each service reacts to the event for its own data (later slices):

| Data | Action |
| --- | --- |
| Operational and personal data (athletes, guardians, staff, attendance, messages, files, sessions, settings) | Hard-deleted |
| Financial records (invoices, payments, ledger) | **Anonymised**, kept for the statutory retention period |
| Safeguarding records | **Sealed** (no access except by court order or the safeguarding lead), kept for the retention period |
| Audit trail | Purged after its own retention period |
| Figentra ID persons | **Survive**: only the link to this academy is removed |
| Backups | Roll off on the normal backup schedule |

## Retention periods

Academy settings in the console (Settings → Data & privacy). Platform defaults are **floors**: an
academy may lengthen a period, never shorten it below the default.

| Record kind | Default | Basis |
| --- | --- | --- |
| Financial records | **10 years** after the VAT period | Bahrain NBR (since 2024). Saudi ZATCA is 6 years; the longer one is the default |
| Safeguarding records | **Until the child turns 25 or 7 years after the case closes, whichever is later** | Safeguarding lead decides |
| Audit trail | 2 years | Operational |

## Slicing

Slice 1 ships this policy, the `closing` state, the close / cancel endpoints and the event.
Per-service erasure handlers, the Data & privacy settings page, the day-7/29 reminders and a
re-prompted second factor at close time are later slices.
