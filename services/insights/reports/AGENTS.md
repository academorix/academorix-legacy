# reports — agent notes

- Never read another service's database. A new figure means a new read model fed by the
  owner's event (or an internal sync endpoint), then a domain function.
- Definitions (rate, no-show, churn, ageing …) are `@academorix/domain` `reports/*` only.
- Finance data (`rpt_invoices`, `rpt_collections`) is served only with `reports.finance`.
- A digest is computed over the recipient's own grants and re-checked at send time.
- `schedule_index` is global by design (ids + times, no PII); everything else is RLS FORCE.
- `academyRollupFigures` (internal, BL 2.12) answers counts and integer minor units for the
  caller's academy only — tenancy's organization roll-up. Never add a name, payer or number to it.
- Account erasure (`identity.account-erased`, ACA-2104, `member-erasure.ts`): the member's
  `rpt_people` row (name → "Deleted user", e-mail → ""), their saved reports' `owner_name`, and an
  adult athlete's own `rpt_athletes` row (name, photo; link from safety's `memberErasureLinks`) are
  masked and marked `erased_at`. Every writer of those rows skips a marked row, so a late event
  never writes the name back. Audit `reports_member.erased`: counts only.

## PII

| Data                         | Table                               | Class    | Notes                                    |
| ---------------------------- | ----------------------------------- | -------- | ---------------------------------------- |
| Athlete names                | `rpt_athletes`                      | pii      | read model; report rows; an adult athlete's own row masked on account erasure |
| Staff / payer names + e-mail | `rpt_people`                        | pii      | recipients, arrears payer names; masked on account erasure |
| Register marks + RSVPs       | `rpt_marks`                         | internal | attendance analytics                     |
| Invoices, amounts due        | `rpt_invoices`                      | internal | finance-restricted                       |
| Collections                  | `rpt_collections`                   | internal | finance-restricted                       |
| CRM lead facts               | `rpt_leads`                         | internal | stage / source only — no contact details |
| Saved report / schedule      | `saved_reports`, `report_schedules` | internal | owner names; recipients are user ids     |
| Term review (row 2.33)       | — (composed per request, never stored) | pii   | attendance from `rpt_marks` under the caller's grants + development's family-visible block (goals, awards, card change, shared coach notes); `reports.view` to read, `reports.export` for CSV / PDF; audit records athlete id, range, format, audience and row count, never content; the file name carries the athlete id, never a name |
| Queued background-job input (ACA-2467): an export's filters and options, the starter's AuthData | `job_inputs` (migration 7, RLS ENABLE + FORCE, tenant from `app.tenant_id`) | pii | the owning job's academy only (its worker runs as the starter); never returned, logged or audited (ids and counts only); deleted when the job completes; after a failure kept (resumable) up to 24 h for \"Try again\", then deleted on a successful retry, the member's Discard or the 24 h purge (hourly `reports-job-inputs-sweep`, which also takes orphans; `lib/job-inputs.ts`) |
