# mediaday (`services/coaching/mediaday`)

Media day: AI studio portraits of athletes. One reference photo plus the real kit photos make one
studio portrait; the face is kept and only kit, light and background change. The product owns the
method (`PORTRAIT_METHOD`, `studio-v1`): nobody types a prompt, and there is no prompt column.

This is row MD-1 of ACA-1068: the service skeleton and the portrait JOB behind a provider
interface with a LOCAL FAKE only (no real provider, no network). Server only, behind the `mediaday`
module flag (off for the pilot and in production: every endpoint answers `failed_precondition`
`mediaday_module_off` until an operator turns it on for an academy). Owner decision 16 Nov: build
it, keep it switched off until its privacy assessment is signed; nothing leaves the UAE.

Service, database and client name: `mediaday`. Tenant and caller always come from AuthData.

The pure half (states, request shape, provider contract, allow-list, result check, the fake) is
`packages/academorix/domain/src/mediaday.ts`; this service is the I/O half.

## Not in this row (clean seams left)

| Row | What | Seam |
| --- | --- | --- |
| MD-2 | the separate "AI portrait" guardian consent | the `// Hook point` in `requestPortrait`; `resultUrl` stays null until it exists |
| MD-4 | likeness / age / kit checks | the same hook point, and `result_unusable` in `failure.ts` |
| MD-5 | coach review, then the guardian approves | a new status word next to `succeeded`; guardian endpoints |
| MD-6 | the "AI-made portrait" mark | on the portrait when it is signed |
| MD-7 | withdrawal deletes portrait, reference and provider copy | `purge.ts` `purgeAthletePortraits` (nothing calls it yet) |
| MD-8 / MD-12 | metering; the provider allow-list as a setting | `PORTRAIT_PROVIDER_ALLOW` is a code constant today |
| MD-9 | the flag in the Apps catalogue | flag `mediaday` exists, off |

## Permission

| Key | Who | Reach |
| --- | --- | --- |
| `mediaday.manage` (L3) | owner, admin, branch manager | request, list and cancel portraits (`can(a, key, null)`: held anywhere in the academy) |

Guardian and athlete permissions belong to the review flow (MD-5).

## Endpoints

Every write takes an `Idempotency-Key` header and is authorised before `idempotent()`.

| Endpoint | Method | Path | Notes |
| --- | --- | --- | --- |
| `requestPortrait` | POST | `/mediaday/portraits` | `athleteId`, `referenceFileId`, `kitFileIds` (1 to 6). The athlete must exist and be active; the photos are the caller's own clean `portrait_reference` / `portrait_kit` uploads (files checks the uploader) and are attached to the athlete. One live (queued / running) job per athlete: another is `mediaday_job_already_live` |
| `listPortraits` | GET | `/mediaday/portraits` | `athleteId`, `status`, `cursor`, `limit` (1 to 100, newest first) |
| `getPortrait` | GET | `/mediaday/portraits/:id` | `resultReady` says the portrait exists; `resultUrl` is ALWAYS null in this row |
| `cancelPortrait` | POST | `/mediaday/portraits/:id/cancel` | only while queued; a running or finished job is `mediaday_job_not_cancellable` |
| `runPortraitJob` | POST | `/internal/mediaday/run-jobs` | not exposed; the cron `mediaday-run-jobs` (every minute) calls it; up to 5 jobs a run |

## The job

`queued -> running -> succeeded | failed`, `running -> queued` (a retry), `queued -> cancelled`
(the rules are `canMovePortrait` in the domain package). The worker claims one job across
academies in a database function (`mediaday_claim_job`, migration 1: `FOR UPDATE SKIP LOCKED`,
tenant id and job id only), then works inside the academy's own RLS context: it checks the photos
are still there and clean, reads their bytes for the provider call only, runs the allow-listed
provider (`provider.ts`: today `fake`; any other name is `mediaday_provider_not_allowed`), checks the
result (`checkPortraitResult`), stores it as a private `portrait_result` slot owned by the athlete
and settles the job. A failure keeps a closed word (`failure.ts`: `provider_failed`,
`result_unusable`, `files_missing`, `timeout`), never the provider's text; a retryable one goes back
to the queue until `PORTRAIT_MAX_ATTEMPTS` (3). A job left running for 15 minutes is taken again, or
failed with `timeout` when no attempts remain. Every status change is a `portrait_events` row.

## Files

| File | What it is |
| --- | --- |
| `encore.service.ts`, `db.ts`, `orm.ts`, `cache.ts`, `support-recorder.ts`, `audit-publish.ts` | the service wiring, as every tenant-data service |
| `entities.ts`, `migrations/1_mediaday.up.sql` | `portrait_jobs`, `portrait_events`; RLS ENABLE + FORCE; the partial unique index of one live job per athlete; the claim and the account-erasure tenant functions |
| `authz.ts` | `managerCaller`, `assertModuleOn`, ids and paging |
| `provider.ts` | the registry: the allow-list is `PORTRAIT_PROVIDER_ALLOW` in the domain package |
| `portrait-files.ts` | every call to platform/files |
| `worker.ts`, `jobs.ts` | the claim and the run; the cron |
| `failure.ts`, `wire.ts` | closed failure words; wire types (no file id, no URL) |
| `erasure.ts`, `member-erasure.ts`, `purge.ts` | tenant erasure; account erasure; the athlete purge seam |
| `field-classes.ts` | the data class of every field |
