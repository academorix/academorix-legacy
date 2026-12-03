# mediaday (`services/showcase/mediaday`)

Media day: AI studio portraits of athletes. One reference photo plus the real kit photos make one
studio portrait; the face is kept and only kit, light and background change. The product owns the
method (`PORTRAIT_METHOD`, `studio-v1`): nobody types a prompt, and there is no prompt column.

This is row MD-1 of ACA-1068: the service skeleton and the portrait JOB behind a provider
interface with a LOCAL FAKE only (no real provider, no network). Server only, behind the `mediaday`
module flag (off in staging and production, `staging: false`; development may keep it on for local
work: every endpoint answers `failed_precondition` `mediaday_module_off` until an operator turns it
on for an academy). Owner decision 16 Nov: build
it, keep it switched off until its privacy assessment is signed; nothing leaves the UAE.

Service, database and client name: `mediaday`. Tenant and caller always come from AuthData.

The pure half (states, request shape, provider contract, allow-list, result check, the fake) is
`packages/academorix/domain/src/core/coaching/mediaday.ts`; this service is the I/O half.

## Not in this row (clean seams left)

| Row | What | Seam |
| --- | --- | --- |
| MD-2 | the separate "AI portrait" guardian consent | the `// Hook point` in `requestPortrait`; `resultUrl` stays null until it exists |
| MD-4 | likeness / age / kit checks | the same hook point, and `result_unusable` in `failure.ts` |
| MD-5 | coach review, then the guardian approves | a new status word next to `succeeded`; guardian endpoints |
| MD-6 | the "AI-made portrait" mark | on the portrait when it is signed |
| MD-7 | withdrawal deletes portrait, reference and provider copy | `purge.ts` `purgeAthletePortraits` (nothing calls it yet) |
| MD-8 | metering on the shared AI credit ledger | built: see "AI credits" below |
| MD-12 | the provider allow-list as a setting | `PORTRAIT_PROVIDER_ALLOW` is a code constant today |
| MD-9 | the flag in the Apps catalogue | flag `mediaday` exists, off |

## Permission

| Key | Who | Reach |
| --- | --- | --- |
| `mediaday.manage` (L3) | owner and admin only (through `*`) | request, list and cancel portraits (`can(a, key, null)`: held anywhere in the academy) |
| `mediaday.look` (L3) | owner, admin, head coach | the academy look (`GET` / `PUT /mediaday/look`): held anywhere, the look has no personal data |
| `mediaday.run` (L3) | owner, admin; head coach and coach on their own teams | team sets and the staff reference photo: on the team's node (`allowedOn`, own-teams for coaches); another team is `not_found` |
| `mediaday.download` (L3) | owner and admin only (through `*`) | download the portraits families chose to use (`POST /mediaday/sets/:id/download`), on the team's node; every use audited |

Branch managers do not hold it: the athlete is not narrowed to a branch yet, so reach narrowing
and the guardian and athlete permissions belong to the review flow (MD-5), where the key may be
given to branch managers.

## Endpoints

Every write takes an `Idempotency-Key` header and is authorised before `idempotent()`.

| Endpoint | Method | Path | Notes |
| --- | --- | --- | --- |
| `requestPortrait` | POST | `/mediaday/portraits` | `athleteId`, `referenceFileId`, `kitFileIds` (1 to 6). The athlete must exist and be active; the photos are the caller's own clean `portrait_reference` / `portrait_kit` uploads (files checks the uploader) and are attached to the athlete. One live (queued / running) job per athlete: another is `mediaday_job_already_live` |
| `listPortraits` | GET | `/mediaday/portraits` | `athleteId`, `status`, `cursor`, `limit` (1 to 100, newest first) |
| `getPortrait` | GET | `/mediaday/portraits/:id` | `resultReady` says the portrait exists; `resultUrl` is ALWAYS null in this row |
| `cancelPortrait` | POST | `/mediaday/portraits/:id/cancel` | only while queued; a running or finished job is `mediaday_job_not_cancellable` |
| `runPortraitJob` | POST | `/internal/mediaday/run-jobs` | not exposed; the cron `mediaday-run-jobs` (every minute) calls it; up to 5 jobs a run |

### Media day sets (ACA-867 slice 2)

Behind the same flag; the overview alone answers `enabled: false` while it is off. Closed words are
the written-out unions of `mediaday-set.ts` (domain). No response carries a child's photo, a
reference photo's file id or a URL.

| Endpoint | Method | Path | Notes |
| --- | --- | --- | --- |
| `mediadayOverview` | GET | `/mediaday/overview` | manage, look or run. Processing acceptance, the look's minimum age, the sets of the teams the caller may run, credits (manage only) |
| `acceptProcessing` | POST | `/mediaday/processing-acceptance` | `mediaday.manage` + step-up; `textVersion` (a `-draft` is `mediaday_processing_text_draft`); append-only |
| `getLook` | GET | `/mediaday/look` | look or run: the version in use and a newer `checking` / `refused` one |
| `saveLook` | PUT | `/mediaday/look` | `mediaday.look`; `expectedVersion` (else `aborted` `mediaday_look_changed`), presets, minimum age 6 to 18, kit photos: a crest and a shirt or tracksuit (else `mediaday_look_incomplete`), the caller's own clean unattached `portrait_kit` uploads |
| `createSet` | POST | `/mediaday/sets` | `mediaday.run` on the team; needs a look in use; one live set per team (`mediaday_set_already_live`); members = the team's active athletes; optional `startsOn` (`YYYY-MM-DD`, today or later, else `mediaday_set_start_date_invalid`) |
| `listSets` | GET | `/mediaday/sets` | reach-filtered; `teamId`, `status`, `cursor`, `limit` |
| `getSet` | GET | `/mediaday/sets/:id` | every member's readiness computed now |
| `setMemberIncluded` | PUT | `/mediaday/sets/:id/members/:athleteId` | `included`; only while `preparing` or `in_review` |
| `askFamilies` | POST | `/mediaday/sets/:id/ask-families` | photo yes and never asked: notify the guardians (the adult athlete from 18) once; no child's name in the notification; one ask per athlete ever |
| `startSet` | POST | `/mediaday/sets/:id/start` | pins the look in use; readiness and both consents read now (`portraitJobConsentAt`); one queued job per ready member; `mediaday_set_nobody_ready` |
| `stopSet` | POST | `/mediaday/sets/:id/stop` | cancels queued jobs; `in_review` if anything was made, else `stopped` |
| `sendSetToFamilies` | POST | `/mediaday/sets/:id/send-to-families` | every portrait coach-approved (MD-5, not built: `mediaday_set_not_reviewed` until it is) |
| `downloadSet` | POST | `/mediaday/sets/:id/download` | `mediaday.download`; "Use it" portraits only (MD-5: no link until it is built); audited with a count |
| `putVenueReferencePhoto` | PUT | `/mediaday/athletes/:athleteId/reference-photo` | `mediaday.run` on the athlete, only with photo AND AI portrait yes (`mediaday_reference_consent_missing`) |
| `putFamilyReferencePhoto` | PUT | `/mediaday/family/athletes/:athleteId/reference-photo` | the athlete's guardian or the adult athlete (server's answer); replaces the previous photo |
| `removeFamilyReferencePhoto` | DELETE | `/mediaday/family/athletes/:athleteId/reference-photo` | same; file then row, at once |
| `sweepReferenceRetention` | POST | `/internal/mediaday/reference-retention` | not exposed; cron `mediaday-reference-retention` (daily) |

**Reference photo retention (CTO 2 Dec 2026).** The daily sweep deletes a reference photo 30 days
after it was added unless a set that is scheduled (`preparing`) or under way (`making`, `in_review`,
`with_families`) holds it, so a photo added for next month's set survives until that set runs; a
scheduled set holds photos only while its start day (`startsOn`, optional when the set is created)
is at most 60 days away, or for 60 days after it was created when it has none, and then the 30-day
rule applies; 30 days after the last set it was in ended; and at once when the athlete's membership with the academy
ended (people: archived or gone; if people can't be read, the time rule alone applies). The storage
object goes first, then the row; one audit event per academy (`portrait.references_expired`,
counts per reason only); safe to repeat. A consent withdrawal, the family's delete and the athlete's
purge delete it at once as before. The rule is `referencePhotoDue` in the domain package.
`portrait_reference` and `portrait_kit` are strict removal purposes in platform/files: a failed
bucket delete keeps the files row and ours until the object is really gone. The sweep tries each
due photo five times with backoff; after that it raises one ops alert per academy
(`media_day_reference_photo.removal_failed`, the photo id and counts only, routed to the alerts
channel) and the next run tries again.

## The job

`queued -> running -> succeeded | failed`, `running -> queued` (a retry), `queued -> cancelled`
(the rules are `canMovePortrait` in the domain package). The worker claims one job across
academies in a database function (`mediaday_claim_job`, migration 1: `FOR UPDATE SKIP LOCKED`,
tenant id and job id only), then works inside the academy's own RLS context: it checks the photos
are still there and clean, reads their bytes for the provider call only, runs the allow-listed
provider (`provider.ts`: today `fake`; any other name is `mediaday_provider_not_allowed`), checks the
result (`checkPortraitResult`), stores it as a private `portrait_result` slot owned by the athlete
and settles the job. A failure keeps a closed word (`failure.ts`: `provider_failed`,
`result_unusable`, `files_missing`, `timeout`, `credits_paused`, `ai_off`, `credits_unavailable`), never the provider's text; a retryable one goes back
to the queue until `PORTRAIT_MAX_ATTEMPTS` (3), with a backoff (`retry_after` = `attempts` minutes
after the failed attempt; the claim skips it until then). A job left running for 15 minutes is put
back (`running -> queued` in the trail) and taken again; the worker ends it with `timeout` when that
was its last attempt. Storing or settling a portrait that throws undoes the provider's copy and the
stored file and fails the attempt (`provider_failed`). Every status change is a `portrait_events` row.

## AI credits (MD-8, owner decision)

Media day has **no pool and no price of its own**. A **succeeded** portrait is charged at the
provider's real cost in AI credits (1 credit = US$0.01, at least 1; `creditsOf` in platform/ai) as
one `ai_usage` row tagged `mediaday.portrait`, so it draws from the plan's monthly AI credits, then
purchased credits, and the academy's own cap and each member's cap apply as they do to a question.
A **failed attempt is never charged** (3 attempts at most, `PORTRAIT_MAX_ATTEMPTS`). The provider
reports its cost on the result (`costMicros`, whole micro-US$, checked by `checkPortraitResult`);
the fake reports US$0.04 (4 credits, `FAKE_PORTRAIT_COST_MICROS`) so the path runs end to end.

Calls (all in `credits.ts`, to platform/ai as the person who asked, from the job's `requestedBy`):
`requestPortrait` asks `ai.admitPortrait` with `checkOnly` (a stopped ledger answers its own error
and nothing is created); the worker asks again, with a 1-credit hold, before the provider is called
(`credits_paused` / `ai_off` end the job without a provider call; `credits_unavailable` is retried);
every exit that is not a succeeded portrait gives the hold back (`ai.releasePortrait`); once the job
is settled `succeeded` the portrait is charged once (`ai.meterPortrait`, keyed by the job, a retry
charges nothing) and the credits are kept on the job (`portrait_jobs.credits`, migration 2). A
ledger failure at that last step never undoes the portrait: `credits` stays empty and the job id is
logged. The job keeps the provider's reported cost (`cost_micros`, migration 3), and a sweep (cron
`mediaday-meter-jobs`, every ten minutes, `credits.ts` `meterUnmetered` through the function
`mediaday_unmetered_jobs`) charges the succeeded portraits of the last week that are still
unmetered, once, as the person who asked. An operator switches the whole thing off with `ai.capabilities.off` = `mediaday`.
The real provider stays blocked until the privacy assessment is signed and UAE processing is
settled: the fake is the only allowed provider.

Photos: the job row is written first, then the photos are attached to the athlete (all or nothing;
if the attach fails the job is removed). A job that ends `cancelled` or failed for good deletes its
reference and kit photos by id, unless another live job of the same athlete names them. A
`succeeded` job keeps its photos for now: the retention decision belongs to MD-7. No file id is
audited.

## Owed to later rows

- **MD-2 (consent):** the photo-consent and AI-portrait-consent check must sit in ALL of
  `requestPortrait`, `processJob` (a withdrawal may land while a job waits) and `getPortrait` (the
  result is shown only while consent stands).
- **MD-5 (showing a portrait):** sign it through `ownedFileUrl` as a derived, EXIF-free variant only
  (variant-only signing for `portrait_result`, like staff photos), and strip GPS EXIF from the
  reference and kit photos before any real provider sees them. A real provider also needs its
  timeout kept under the 15-minute stale reclaim, or a heartbeat on the running job.
- **Inputs:** HEIC is not accepted (jpeg, png and webp only, as `checkPortraitResult` and
  `PORTRAIT_IMAGE_MIME` say); the upload route accepts HEIC for the purpose, so a HEIC upload is
  refused at request time with `mediaday_file_wrong_kind`.
- **Read-only academy:** the worker runs for an academy that has gone read-only (it acts as the
  system, outside the read-only middleware); decide with the billing rules whether it should wait.
- **Purge race (MD-7):** `purgeAthletePortraits` and a new job for the same athlete can race: the
  purge must take the athlete's live-job slot (cancel live jobs first) before deleting.

## Files

| File | What it is |
| --- | --- |
| `encore.service.ts`, `db.ts`, `orm.ts`, `cache.ts`, `support-recorder.ts`, `audit-publish.ts` | the service wiring, as every tenant-data service |
| `entities.ts`, `migrations/1_mediaday.up.sql` | `portrait_jobs`, `portrait_events`; RLS ENABLE + FORCE; the partial unique index of one live job per athlete; the claim and the account-erasure tenant functions |
| `migrations/4_media_day_sets.up.sql` | ACA-867 slice 1: `look_versions`, `team_sets`, `set_members`, `reference_photos`, `ai_portrait_asks`, `processing_acceptances` (RLS ENABLE + FORCE each), `portrait_jobs.set_id`; one look in use, one live set per team, one active reference photo, one ask per athlete ever; append-only acceptances (trigger); the account-erasure function reads every new `*_by` column. No endpoint uses them yet (flag `mediaday` off). Pure rules: `mediaday-set.ts` in @academorix/domain |
| `authz.ts` | `managerCaller`, `assertModuleOn`, ids and paging |
| `provider.ts` | the registry: the allow-list is `PORTRAIT_PROVIDER_ALLOW` in the domain package |
| `portrait-files.ts` | every call to platform/files |
| `worker.ts`, `jobs.ts` | the claim and the run; the cron |
| `failure.ts`, `wire.ts` | closed failure words; wire types (no file id, no URL) |
| `erasure.ts`, `member-erasure.ts`, `purge.ts` | tenant erasure; account erasure; the athlete purge seam |
| `field-classes.ts` | the data class of every field |
