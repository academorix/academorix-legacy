# onboarding — agent notes

- **Progress only.** This service records journey runs and sample loads. It never writes another
  service's data or tables.
  - A step's settings are written by their owner's API from the client, each with
    `stepWriteKey(runId, step, record)` as the idempotency key.
  - The sample rows are created and removed by tenancy's sample engine
    (`tenancy.seedSampleTenant` / `removeSampleData`, registry `tenancy.sample_records`).
- **Journeys are coded, not configured.** They live in `@academorix/domain` `onboarding.ts`. Do not
  add a table of steps, because a runtime schema engine is rejected (R7).
- **Runs move forward only.** Every transition goes through `reduceRun`:
  - completed ∪ skipped only grows;
  - the status only moves forward;
  - a run completes once.
- **Who can access a run.**
  - A personal or arrival run is its user's alone: `user_id = AuthData.userID`.
  - The academy run needs `settings.tenant.edit`.
  - Everything else is `not_found`.
- **Answers are never credentials, card data or files** (`assertSafeAnswers`).
  - Passkeys, 2FA secrets and backup codes stay in identity (spec 044).
  - Stripe stays in commerce, and only its hosted link is used.
- **Sample data loads one at a time per academy, in the background.** `POST` only queues it
  (`events.ts` `sample-load-requested`, worker in `sample.ts`, no retries); never seed inside a
  request again — the seed is dozens of owner calls and timed out (row 20.3).
  - The load is audited (`sample_data.loaded` / `sample_data.removed`) with its size and row counts.
  - When a load fails part-way, the service removes what that load created.

## PII

| Data                                     | Table          | Class    | Notes                                                                    |
| ---------------------------------------- | -------------- | -------- | ------------------------------------------------------------------------ |
| Member's user id                         | `journey_runs` | internal | personal runs are read by their user only                                |
| Step answers (locale, mode, preset, quiet hours, toggles; academy: names of branches / teams, invitee names and emails while a draft) | `journey_runs` | personal | invitee emails sit in the staff step's answers until the step completes; never logged, audited or sent in events |
| Sample load (size, counts, who loaded)   | `sample_loads` | internal | counts only; the sample people are fictional and live in their owners    |
