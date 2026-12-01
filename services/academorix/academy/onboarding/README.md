# onboarding

Spec 045 (onboarding; its folder was never part of this repo) defines two journeys, and spec 057
§6.3 (`apps/academorix/help/src/internal/specs/057-app-icons-branding-persona-settings/brief.md`) a third:

- the **personal journey**, which every member runs on first sign-in;
- the **academy journey**, which the founder runs after sign-up;
- the **arrival journey** (mobile only), which every member runs after the personal one: profile,
  then the persona steps their grants call for (`arrivalStepsFor`: children for a guardian,
  athlete, roster for a coach, frontDesk for front desk / `reception.checkin`). The steps that
  don't apply are recorded as skipped when the run is created; the summary's `arrival.steps`
  lists the applicable ones and `arrival.autoOpen` is true until a run exists and is put off or
  done.

All can be resumed on any device. The service also handles "start with sample data".

The journeys are coded in `@academorix/domain` (`onboarding.ts`). The clients run them through `useJourney` in `@academorix/api/react`:

- the device copy is written at once;
- the server copy is debounced;
- when resuming, the newer draft wins.

## Endpoints

| Endpoint                                                | Contract method          | Who                                    |
| ------------------------------------------------------- | ------------------------ | -------------------------------------- |
| `GET /onboarding/summary`                               | `onboardingSummary`      | any member (academy part: settings.tenant.edit) |
| `GET /onboarding/analytics?journey=` | `onboardingAnalytics` | settings.tenant.edit — per-step funnel (counts only), from `journeyFunnel` in `@academorix/domain` |
| `POST /onboarding/runs`                                 | `startOnboardingRun`     | personal / arrival: any member; academy: settings.tenant.edit |
| `GET /onboarding/runs/:runId`                           | `onboardingRun`          | the run's user / settings.tenant.edit  |
| `PATCH /onboarding/runs/:runId/draft`                   | `saveOnboardingDraft`    | 〃                                     |
| `PUT /onboarding/runs/:runId/steps/:stepId/complete`    | `completeOnboardingStep` | 〃                                     |
| `PUT /onboarding/runs/:runId/steps/:stepId/skip`        | `skipOnboardingStep`     | 〃                                     |
| `PUT /onboarding/runs/:runId/position`                  | `saveOnboardingPosition` | 〃 — records `lastStep` only (resume); a complete run ignores it |
| `PUT /onboarding/runs/:runId/finish-later`              | `finishOnboardingLater`  | 〃                                     |
| `GET /onboarding/sample`                                | `onboardingSample`       | any member (the banner)                |
| `POST /onboarding/sample`                               | `loadOnboardingSample`   | settings.tenant.edit (queues; returns `loading`) |
| `DELETE /onboarding/sample`                             | `removeOnboardingSample` | settings.tenant.edit                   |
| `POST /internal/onboarding/summary` (not exposed)       | —                        | `config` (spec 042's member payload)   |

## Notes

- **Writes are idempotent.** Every write takes an `Idempotency-Key`, and a replay returns the first answer.
- **Starting a run.**
  - `start` returns the existing run when there is one.
  - A run created `not_started` auto-opens before the home screen.
  - Sign-up starts both journeys for the founder. Accepting a staff invite (`iam.acceptStaffInvite`) starts the personal journey for the invitee.
  - Accounts that never get a run (seeded demo accounts, for example) are not interrupted. They can start from Settings.
- **Drafts are newest-wins by `updatedAt`.** Times ahead of the server clock by more than a minute are clamped.
- **"Finish later"** keeps the run `in_progress` and sets `deferredAt`, so it stops auto-opening. The next step the member finishes clears it.
- **Sample data** is created and removed by tenancy (`tenancy/sample.ts`): a sample branch, squads, season, plan, adult athletes, sessions and a register, every id in `tenancy.sample_records`. The load runs in the background (rows 20.3 / 20.14): the request publishes `sample-load-requested` and returns `loading`; the `onboarding-sample-load` worker seeds as the requesting member, reports progress on a notifications background job (the bell's "Running" group) and finishes with a done / failed inbox notification. A load silent for 15 minutes reads as failed and may be retried. Removal deletes every row referencing those ids in every service (`services/platform/service-kit/seed/sample-data.ts`).

## Generated files

`service.declaration.ts` declares the service (name, middlewares, database, idempotency, audit, erasure, the sample-load
subscription, the eight generated endpoints). `pnpm academorix gen service academorix/academy/onboarding` turns it into
`encore.service.ts`, `db.ts`, `orm.ts`, `cache.ts`, `audit-publish.ts`, `erasure.ts`, `subscriptions.ts` and `api.ts`; add
`--check` to verify them (exit 1 if one is stale, missing or edited by hand). These eight files are generated: edit the
declaration, never them. The handlers of the eight endpoints are in `handlers.ts` (and `sampleStateHandler` in
`sample.ts`); `startOnboardingRun` (`start.ts`), `onboardingSummary` (`summary.ts`), the two sample writes (`sample.ts`)
and the internal summary (`internal.ts`) are written by hand.

```bash
encore test onboarding/order.test.ts onboarding/runs.test.ts onboarding/isolation.test.ts onboarding/migrations.test.ts
```
