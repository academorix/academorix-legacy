# onboarding

Spec 045 (`.agents/specs/045-onboarding/`) defines two journeys:

- the **personal journey**, which every member runs on first sign-in;
- the **academy journey**, which the founder runs after sign-up.

Both can be resumed on any device. The service also handles "start with sample data".

The journeys are coded in `@academorix/domain` (`onboarding.ts`). The clients run them through `useJourney` in `@academorix/api/react`:

- the device copy is written at once;
- the server copy is debounced;
- when resuming, the newer draft wins.

## Endpoints

| Endpoint                                                | Contract method          | Who                                    |
| ------------------------------------------------------- | ------------------------ | -------------------------------------- |
| `GET /onboarding/summary`                               | `onboardingSummary`      | any member (academy part: settings.tenant.edit) |
| `POST /onboarding/runs`                                 | `startOnboardingRun`     | personal: any member; academy: settings.tenant.edit |
| `GET /onboarding/runs/:runId`                           | `onboardingRun`          | the run's user / settings.tenant.edit  |
| `PATCH /onboarding/runs/:runId/draft`                   | `saveOnboardingDraft`    | 〃                                     |
| `PUT /onboarding/runs/:runId/steps/:stepId/complete`    | `completeOnboardingStep` | 〃                                     |
| `PUT /onboarding/runs/:runId/steps/:stepId/skip`        | `skipOnboardingStep`     | 〃                                     |
| `PUT /onboarding/runs/:runId/finish-later`              | `finishOnboardingLater`  | 〃                                     |
| `GET /onboarding/sample`                                | `onboardingSample`       | any member (the banner)                |
| `POST /onboarding/sample`                               | `loadOnboardingSample`   | settings.tenant.edit                   |
| `DELETE /onboarding/sample`                             | `removeOnboardingSample` | settings.tenant.edit                   |
| `POST /internal/onboarding/summary` (not exposed)       | —                        | `config` (spec 042's member payload)   |

## Notes

- **Writes are idempotent.** Every write takes an `Idempotency-Key`, and a replay returns the first answer.
- **Starting a run.**
  - `start` returns the existing run when there is one.
  - A run created `not_started` auto-opens before the home screen.
  - Sign-up starts both journeys for the founder. Spec 044's invite acceptance starts the personal journey for invited staff (INTEGRATION(044)).
  - Accounts that never get a run (seeded demo accounts, for example) are not interrupted. They can start from Settings.
- **Drafts are newest-wins by `updatedAt`.** Times ahead of the server clock by more than a minute are clamped.
- **"Finish later"** keeps the run `in_progress` and sets `deferredAt`, so it stops auto-opening. The next step the member finishes clears it.
- **Sample data** is created and removed by tenancy (`tenancy/sample.ts`): a sample branch, squads, season, plan, adult athletes, sessions and a register, every id in `tenancy.sample_records`; removal deletes every row referencing those ids in every service (`services/lib/seed/sample-data.ts`).

```bash
encore test onboarding/runs.test.ts onboarding/isolation.test.ts onboarding/migrations.test.ts
```
