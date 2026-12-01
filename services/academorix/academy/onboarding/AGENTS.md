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

## Generated files

- The service is declared in `service.declaration.ts` (literals only; the generator reads it, never runs it).
  `pnpm academorix gen service academorix/academy/onboarding` writes `encore.service.ts`, `db.ts`, `orm.ts`, `cache.ts`,
  `audit-publish.ts`, `erasure.ts`, `subscriptions.ts` and `api.ts`; `--check` exits 1 when one is stale, missing or
  edited by hand. **Never edit those eight files**: change the declaration and run the command.
- Generated endpoints: `onboardingRun`, `saveOnboardingDraft`, `completeOnboardingStep`, `skipOnboardingStep`,
  `finishOnboardingLater`, `saveOnboardingPosition`, `onboardingAnalytics` and `onboardingSample`. Their handlers are plain
  functions in `handlers.ts` (and `sampleStateHandler` in `sample.ts`), their wire types in `wire.ts`. The order in the
  generated wrapper is fixed: session, input check (`prepare`), key and replay, one transaction in which the run is locked
  and the ownership rule (`assertAccess`) is read from the row. The run writes record no audit line (`audit: null`);
  do not add one without changing the declaration and the AGENTS PII table.
- `onboardingAnalytics` keeps its two checks, the known journey and then the academy owner / admin (with its own
  `onboarding_only_academy_owner_or_admin_sees` code), in `prepareAnalytics`, in that order.
- Written by hand and listed under `handWritten`: `startOnboardingRun` (`start.ts`: the permission is checked inside the
  replay and the transaction is wrapped in `retryOnConflict`), `onboardingSummary` (`summary.ts`: four reads, each in its
  own transaction, run concurrently), `loadOnboardingSample` and `removeOnboardingSample` (`sample.ts`: a cross-service call
  and a publish outside the transaction) and the internal summary (`internal.ts`: tenant and user come from the body).
  `order.test.ts` pins the order of all of them.

## PII

| Data                                     | Table          | Class    | Notes                                                                    |
| ---------------------------------------- | -------------- | -------- | ------------------------------------------------------------------------ |
| Member's user id                         | `journey_runs` | internal | personal runs are read by their user only                                |
| Step answers (locale, mode, preset, quiet hours, toggles; academy: names of branches / teams, invitee names and emails while a draft) | `journey_runs` | personal | invitee emails sit in the staff step's answers until the step completes; never logged, audited or sent in events |
| Sample load (size, counts, who loaded)   | `sample_loads` | internal | counts only; the sample people are fictional and live in their owners    |
