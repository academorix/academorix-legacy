# mediaday — agent notes

AI studio portraits of athletes (README.md lists the endpoints). Server only, behind the
`mediaday` module flag, local fake provider only. Children's faces and generative AI: read the PII
table before changing anything.

- Tenant comes from `AuthData` only (`withTenant`, RLS ENABLE + FORCE on both tables). Endpoint
  files are named `api*.ts`; no `orm.em` in them. Authorise (`managerCaller`), then
  `await assertModuleOn(a)`, then `idempotent()`. Public ids at the boundary (`mdp_`, `mde_`).
- The pure rules (states, request shape, provider contract, allow-list, result check, the fake)
  live in `@academorix/domain` `mediaday.ts`. Do not copy them here; closed word lists are written
  as explicit unions (Encore's parser refuses `(typeof LIST)[number]`), as in `failure.ts`.
- The method is a code constant (`PORTRAIT_METHOD`). There is no prompt, no free text from anyone,
  no prompt column. Never add one.
- A real provider is added only to `PORTRAIT_PROVIDER_ALLOW` AND only after the Media day privacy
  assessment is signed, UAE processing is settled and its credentials are an Encore `secret()` set
  by a human (read through `readAppSecret()`). Until then `provider.ts` refuses everything but
  `fake` (`mediaday_provider_not_allowed`). Tests never call a real provider.
- No file bytes in the database, a log, an audit event or a response. Files are platform/files ids
  (`portrait_reference`, `portrait_kit`, `portrait_result`, owner = the athlete); the generic
  download route answers nobody for them. A portrait is shown only through a signed link minted
  here after the consent, review and approval checks (MD-2, MD-5): until then `resultUrl` is
  ALWAYS null (`wire.ts`). Do not hand out a link before those rows exist.
- The worker's claim is the database function `mediaday_claim_job` (`FOR UPDATE SKIP LOCKED`). The
  worker never stores or logs the provider's error text: it maps a failure onto `failure.ts`. A
  settle checks `attempts` still equals the claimed attempt, so a late worker can't overwrite.
- `portrait_events` is append-only: no endpoint updates or deletes a row.
- Audit (through `audit-publish.ts`): `portrait.requested | started | succeeded | failed |
  cancelled`: ids (portrait, athlete), status words, the failure word, attempts and counts only.
  Never a file id or name, a prompt or the provider's text.
- Error codes are `mediaday_*` in `packages/academorix/domain/src/core/errors/error-codes-services.error.ts`.
- Secrets: none yet.

## Media day sets (ACA-867, slices 1 and 2)

- Six tables from migration 4: `look_versions`, `team_sets`, `set_members`, `reference_photos`,
  `ai_portrait_asks`, `processing_acceptances`, plus `portrait_jobs.set_id`. All RLS ENABLE + FORCE
  (tenant from the session); the isolation proof is `src/__tests__/sets-isolation.test.ts`.
- Slice 2 endpoints: `api-sets.action.ts` (overview, processing acceptance, look, sets) and
  `api-reference.action.ts` (reference photos, the retention sweep). Reach: `sets-authz.function.ts`
  (`mediaday.run` on the team's node, own-teams for coaches; outside it `not_found`); other
  services' reads: `sets-reads.function.ts` only. The AI portrait answer (`aiPortraitAnswers`)
  FAILS CLOSED until ACA-1969 lands: wire it to `safety.aiPortraitConsents` then, never to a guess.
  Send-to-families and download wait for MD-5's review rows (`coachApprovedJobIds`,
  `familyChosenLinks` answer nothing until then).
- The pure rules live in `@academorix/domain` `mediaday-set.ts`:
  `portraitJobConsentAt` (no job starts without a photo consent in force for THAT athlete and the
  AI portrait yes, read at job time, and again by the worker before the provider call),
  `mediadayWithdrawalPlan` (what a withdrawal deletes), `referencePhotoDue` / `referencePhotosDue`
  (CTO 2 Dec: 30 days after upload unless a scheduled or live set holds it, 30 days after its last
  set ended, at once when the athlete left; a scheduled set holds only while its start day is at
  most 60 days away, or 60 days after it was created without one: `setHoldsReferencePhotos`), the
  readiness display (`MEDIADAY_READINESS_DISPLAY`: icon and word; a photo "no" reads Declined),
  and the audit changes (counts only). Never copy them here. The sweep
  (`reference-photos.service.ts`) deletes the object first, then the row; `portrait_reference` and
  `portrait_kit` are strict removal purposes in platform/files, so a failed bucket delete keeps both
  rows. Each due photo gets five tries with backoff; then one ops alert per academy
  (`media_day_reference_photo.removal_failed`, routed by support to the alerts channel: the photo
  id and counts only) and the rest wait for the next run.
- Readiness is computed on every read, never stored. A set job's kit photos are the academy look's:
  cleanup skips jobs with `set_id` (their reference photo follows `reference_photos`).
- `processing_acceptances` is append-only by trigger: only clearing `accepted_by` (account erasure)
  and tenant erasure (`app.erasing`) get through.
- Permission keys `mediaday.look`, `mediaday.run`, `mediaday.download` (iam, L3) are checked by the
  slice 2 endpoints. Migration 6 adds `mediaday_reference_photo_tenants()` (tenant ids, the
  sweep's cross-academy read) and the optional `team_sets.starts_on`. Land order (CTO 2 Dec):
  4 = slice 1, 5 = ACA-1969, 6 = this; the write-freeze journal takes the next free number.
- The photo answer comes from safety's `photoConsents` (`allowed` and `declined` ids): a "no" is
  `photo_consent_refused` (Declined), never waiting; anyone in neither list has no answer in force.

## Known limits (decisions to confirm)

- Only staff with `mediaday.manage` request, list and cancel, and only owners and admins hold it
  (through `*`; branch managers do not). The check is "held anywhere" and the athlete is only
  checked to exist and be active, so the key must not go to branch managers until reach narrowing
  exists. Reach narrowing and the guardian flows are MD-5.
- No consent check yet: neither the athlete's photo consent nor the separate AI-portrait consent
  (MD-2) is read. That is why the module stays off (staging and production) and `resultUrl` stays
  null. MD-2 must put the check in BOTH `requestPortrait` and `processJob` (a withdrawal can land
  while a job waits) and in `getPortrait`.
- Cancel only while queued (the domain rules forbid cancelling a running job).
- A job requested while the flag was on still finishes if the flag is switched off meanwhile.
- Account erasure clears the staff link only; the portraits are the athlete's records and go with
  the athlete's consent withdrawal (`purge.ts`, MD-7), tenant erasure and files' own erasure.
- Photos: a job that ends cancelled or failed for good deletes its reference and kit photos by id
  (`cleanup.ts`, unless another live job of the athlete names them); a succeeded job KEEPS them for
  now. How long a succeeded job's photos and portrait stay is the retention decision of the
  withdrawal row (MD-7). Never put a file id in audit.

## Owed to later rows

- MD-2: consent check in `requestPortrait`, `processJob` and `getPortrait` (see above).
- MD-5: sign a portrait only through `ownedFileUrl` as a derived, EXIF-free variant (variant-only
  signing for `portrait_result`); strip GPS EXIF from the reference and kit photos before any real
  provider; a provider timeout must stay under the 15-minute stale reclaim, or the running job needs
  a heartbeat.
- HEIC is not accepted (jpeg, png, webp): a HEIC upload is refused at request time.
- The worker runs for a read-only academy (it acts as the system); decide with billing.
- `purgeAthletePortraits` and a new job can race: the purge must cancel live jobs first (MD-7).

## PII

| Data | Where | Class | Notes |
| --- | --- | --- | --- |
| A child's reference photo and kit photos | platform/files slots `portrait_reference`, `portrait_kit` (private bucket, scan-gated, owner = the athlete); `portrait_jobs.reference_file_id`, `.kit_file_ids` (ids only) | personal | the caller's own clean uploads; read as bytes only for the provider call (local fake today); never downloadable by the generic route; deleted with the athlete's consent withdrawal (MD-7) |
| The generated portrait | platform/files slot `portrait_result` (private, owner = the athlete); `portrait_jobs.result_file_id` (id only) | personal | never a public URL; `resultUrl` null until the consent / review / approval rows exist; "AI-made portrait" mark is MD-6 |
| Which athlete has a portrait job, who asked, status, attempts, times | `portrait_jobs`, `portrait_events` | personal (athlete id) / internal | staff with `mediaday.manage`; `requested_by` and `actor_id` cleared on account erasure; rows deleted with the athlete's purge and with tenant erasure |
| The provider's handle (`provider_ref`) | `portrait_jobs.provider_ref` | personal | kept only so a withdrawal can delete the provider's copy; never returned |
| Failure word | `portrait_jobs.failure_code` | internal | a closed word; never the provider's error text |
| A child's reference photo for a set (`reference_photos.file_id`, slot `portrait_reference`, owner = the athlete) | platform/files private bucket; the table keeps an id | special handling (a child's photo) | never in a list, a notification, analytics, a log or an audit event; no URL in any response; deleted at once on the family's delete, on a withdrawal (`purge.ts`), with the athlete's purge and when the athlete's membership ended; otherwise 30 days after upload unless a scheduled or live set holds it (a scheduled set only while its start day is at most 60 days away, or 60 days after it was created without one), and 30 days after the last set it was in ended (CTO 2 Dec; daily sweep, object and row together, strict removal: the rows stay until the object is gone, five tries then an ops alert with ids and counts only; counts-only audit) |
| Set and member rows (athlete id, included, left-out word, job link, tries) | `team_sets`, `set_members` | personal (athlete id) | the team's coaches (`mediaday.run` on the node), owners, admins; deleted with tenant erasure; `started_by` cleared on account erasure |
| The one AI portrait ask (athlete id, asker, time) | `ai_portrait_asks` | personal (athlete id) | coaches and admins; one per athlete ever; kept on a withdrawal (the record they were asked); `asked_by` cleared on account erasure |
| The academy look (preset words, minimum age, kit photo ids, check words, author) | `look_versions` | internal (the author id is cleared on account erasure) | kit photos are objects, never a person; private, signed links only |
| Processing acceptance (user id, time, text version, region `uae`) | `processing_acceptances` | internal | owners, admins; append-only; `accepted_by` cleared on account erasure |
| Credits a succeeded portrait was charged (MD-8) | `portrait_jobs.credits` (a count); the charge itself is one `ai_usage` row (capability `mediaday.portrait`, cost in micro-US$, credits, the requester's user id) in platform/ai | internal | a number, never a photo, name or provider text; the ledger row goes with the member's erasure like any `ai_usage` row; owners / admins see credits by capability in the AI credits view; a failed attempt writes no row |
