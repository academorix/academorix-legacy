# DPIA note: Media day AI portraits (ACA-1068, row MD-L2)

Status: **draft, needs owner sign-off before the `mediaday` module is switched on for any academy,
and before any real portrait provider is added to `PORTRAIT_PROVIDER_ALLOW`.** The owner deferred
this assessment on the evening of 14 Nov 2026 until before real use (ACA-1458); this is the draft
for him to read and sign.

The service is built behind the `mediaday` module flag, which is off in staging and production.
Only a local fake provider exists: no child's photo goes to any outside service today. The code is
on branch `feat/aca-1068-mediaday-portrait-job-2026-11-19` (`e051239aa1`, also kept as
`refs/archive/2026-11-25/feat/aca-1068-mediaday-portrait-job-2026-11-19` on the build box). It is
not on `development` yet. Its tests were written last and have not been run (commit `fdec278c7f`).

The code paths below are the branch's own, from before the repository moved to its current layout:
its service folder `services/coaching/mediaday` will sit with the other coaching services under
`services/academorix/` when it is brought onto `development`. The other assessments named here
sit next to this one in `apps/academorix/docs/src/internal/policies/`.

The owner's 25 Nov ruling to switch every AI feature on for day one covers the `ai.*` product flags
(the Assistant and its features). Media day is not an `ai.*` flag and is not on `development`, so
this draft reads it as not covered: Media day stays off until this assessment is signed. The
signer should confirm that reading.

## Processing

| Item | Answer |
| --- | --- |
| Purpose | A studio portrait of an athlete for the academy, without a photographer: one ordinary photo of the athlete plus photos of the real kit make one studio portrait. The face is kept; only the kit, the light and the background change |
| Data in | One reference photo of the athlete (file slot `portrait_reference`) and one to six photos of the real kit (`portrait_kit`), JPEG, PNG or WebP. Uploaded today by staff holding `mediaday.manage`. The method is a fixed id in code (`PORTRAIT_METHOD`, `studio-v1`): there is no prompt and no free text from anyone |
| Data out | One generated portrait image (`portrait_result`), a private file owned by the athlete. The job record (`portrait_jobs`): athlete id, who asked, status, attempts, a closed failure word, the provider's name and its own handle for the portrait (`provider_ref`), times. An append-only status trail (`portrait_events`) |
| Subjects | Athletes, mostly minors, of any age (owner, 14 Nov). The staff member who asked |
| Special risk | A realistic, AI-made image of a real child's face. This is a deliberate exception to the stylised-only rule of the avatar pipeline (`dpia-stylised-avatars.md`, `checkAvatarResult` refuses photoreal output for everyone): the owner kept Media day as a separate tool that keeps the real face (16 Nov) |
| Recipients | Today: staff with `mediaday.manage` (owners and admins) see the job and its status, never the portrait (`resultUrl` is always null). Once built (MD-5): the coach reviews, then the child's guardian approves their own child's portrait before anyone else sees it. One portrait provider as processor, **in the UAE only** (owner, 14 Nov); none is chosen, and none is allowed in code |
| Lawful basis | Photo consent of every linked guardian (adult athlete: their own) **and** a separate "AI portrait" consent from the guardian (owner, 14 Nov). The separate consent is not built yet (MD-2) |
| Retention | Built: a job that is cancelled or fails for good deletes its reference and kit photos. A job that succeeds keeps its photos and the portrait for now. Proposed: withdrawal of either consent deletes the portrait, the photos and the provider's copy (MD-7); the retention of a succeeded job's photos is open (decision 2 below). **Reference photos for team sets (ACA-867, CTO 2 Dec 2026):** deleted 30 days after upload unless a set that is scheduled or under way holds them (a photo added for next month's set survives until that set runs); a scheduled set holds them only while its start date is at most 60 days away, or for 60 days after it was created when it has no date, after which the 30-day rule applies; 30 days after the last set they were in ended; at once when the athlete's membership with the academy ends, on the family's delete, on a withdrawal of either consent and with the athlete's purge. A daily sweep deletes the storage object and the row together, is safe to repeat, and audits counts only. Reference and kit photos are strict removals: a failed storage delete keeps the record until the object is really gone, is retried with backoff, and after five failed tries raises an ops alert carrying ids and counts only |

## Owner decisions

### Decided (14 to 17 Nov 2026)

These are recorded as decided. The code header in `packages/academorix/domain/src/mediaday.ts`
and the service `README.md` carry the same words.

1. **One reference photo plus the real kit photos make one studio portrait** (14 to 16 Nov). The
   code allows exactly one reference photo and one to six kit photos (`checkPortraitRequest`).
2. **The face is kept; only the kit, the light and the background change** (14 Nov). Full
   generation of a new likeness is not offered.
3. **The product owns the method; no free text from anyone** (14 to 16 Nov). `PORTRAIT_METHOD` is a
   code constant; there is no prompt column, and the provider is never given text a user wrote.
4. **No processing of children's photos outside the UAE** (14 Nov). It waits for an image model in
   the UAE, or for a signed separate consent plus a new assessment.
5. **Any age, with the guardian's separate "AI portrait" consent, and the guardian approves first**
   (14 Nov): no portrait is shown to anyone else before the guardian approves it.
6. **Built, and kept switched off until this assessment is signed** (16 Nov). The assessment
   itself was deferred until before real use (14 Nov, evening).
7. **Media day stays a separate tool from the athlete character** (16 Nov): the stylised character
   and 3D avatar are one style; Media day's realistic portraits are not part of it.
8. **The "Coming" label stays on AI portraits** (17 Nov): it is after launch.

The owner also wrote "media day consent confirmed" on 15 Nov. This draft reads it as the pilot
families' agreement to the portraits made by hand with an outside image tool on 14 Nov, before
this feature existed. It is not the in-product consent of decision 5. The signer should confirm
that reading, and that the outside tool's training setting was off.

### Still open

1. **The provider.** Which image model, running in the UAE, with a data processing agreement,
   no training on inputs, deletion of the source photos after generation and deletion of a
   portrait by id (`PortraitProvider.remove`). No such provider is chosen. Until one is, Media day
   can't run for a real child.
2. **Retention.** How long a succeeded job keeps the reference and kit photos (proposed: deleted
   once the guardian approves or rejects the portrait, and at the latest after 30 days), and how
   long the portrait stays (proposed: while both consents stand and the athlete is active; deleted
   on withdrawal, on leaving the academy and with the athlete).
3. **Public use.** Proposed on 14 Nov: a portrait is used outside the academy (website, social
   channels, print) only with an explicit Consent Centre Marketing "yes", as the community's
   sharing rule (CD-22). Confirm.
4. **Who may ask for a portrait.** Today owners and admins only. Branch managers only after the
   athlete is narrowed to the caller's reach (MD-5).
5. **Automatic checks** (MD-4): whether likeness, age and kit checks are required before launch,
   or the coach's review and the guardian's approval are accepted as the only checks.
6. **The "AI-made portrait" mark** (MD-6): proposed as required on every portrait shown, with
   provenance kept with the file.
7. **A read-only academy.** The worker still runs for an academy that has gone read-only (it acts
   as the system). Decide with the billing rules whether queued jobs wait.

## Risks and controls

- **A portrait made or shown without consent.** No consent is checked yet (MD-2 not built). That
  is why the module stays off and `resultUrl` stays null. The check must sit in all three of
  `requestPortrait`, the worker's `processJob` (a withdrawal can land while a job waits) and
  `getPortrait`, and one guardian refusing wins.
- **A realistic image of a real child.** The method is fixed and nobody types a prompt. The face
  is kept by design. The result check today confirms only that the provider sent a non-empty image
  from the product's own method (`checkPortraitResult`): it does not check likeness, age or
  clothing (MD-4). Coach review and the guardian's approval (MD-5) and the "AI-made portrait" mark
  (MD-6) are not built. The local fake makes no likeness.
- **Children's photos reaching a provider.** The allow-list is a code constant holding only
  `fake`; any other name is refused (`mediaday_provider_not_allowed`, `provider.ts`), so a stored
  provider name can't start a call nobody approved. A provider receives the photo bytes and the
  method id only, never a name or text. Its error text is never stored, logged or returned: the
  worker maps a failure onto a closed word (`failure.ts`). Its credentials will be an Encore
  `secret()` set by a human and read through `readAppSecret()`. Location data in the photos' EXIF
  is not stripped yet: it must be before any real provider (MD-5).
- **Exposure of photos and portraits.** Every file is a private platform/files slot owned by the
  athlete; the generic download route answers nobody for these purposes. No file id, file name or
  URL goes out in a response, a log or an audit event (`wire.ts`). A portrait will be shown only
  through a signed link to a derived, EXIF-free copy (`ownedFileUrl`, MD-5). Both tables have RLS
  ENABLE + FORCE; the tenant comes from the session only.
- **Reach of the permission.** `mediaday.manage` is held by owners and admins only (through `*`)
  and is checked as "held anywhere in the academy"; the athlete is only checked to exist and be
  active. It must not be given to branch managers until reach narrowing exists (MD-5).
- **Withdrawal and deletion.** `purgeAthletePortraits` (`purge.ts`) deletes the provider's copy,
  the photos, the portrait and the job rows, but nothing calls it yet (MD-7), and a new job can race
  it: the purge must cancel live jobs first. Tenant erasure deletes the rows; the files go with
  platform/files' own erasure of the academy. Account erasure of a staff member clears who asked
  and who cancelled; the portraits are the athlete's records and stay.
- **Logs and audit.** Audit records `portrait.requested | started | succeeded | failed |
  cancelled` with ids (portrait, athlete), status words, the failure word, attempts and counts
  only. `portrait_events` is append-only.
- **Running jobs.** The worker claims one job at a time across academies in a database function
  (`mediaday_claim_job`, `FOR UPDATE SKIP LOCKED`) and works inside the academy's own RLS context.
  A job left running for 15 minutes is put back; a settle checks the attempt it claimed, so a late
  worker can't overwrite. A real provider's timeout must stay under 15 minutes, or the job needs a
  heartbeat.

---

## Residual risk: for the signer

*Drafted on 2026-11-26 for ACA-1458, in the form of `dpia-academy-community.md`. It is a proposal
until the sign-off block below carries a signature. Code read: branch
`feat/aca-1068-mediaday-portrait-job-2026-11-19` at `e051239aa1` (row MD-1 only):
`services/coaching/mediaday/AGENTS.md`, `README.md`, the endpoints, worker, purge, erasure and
migration 1, and `packages/academorix/domain/src/mediaday.ts`. Owner decisions: 14, 15, 16 and 17
Nov 2026, listed above. Nothing was run; this is from reading the code.*

Likelihood and impact are the drafter's first estimate on a low / medium / high scale. The signer
should change them where they disagree.

### Risk by risk

#### 1. A child's portrait made without consent

- **Likelihood:** high while MD-2 is missing; low once it is built. **Impact:** high.
- **What can happen:** staff upload a child's photo and a portrait is made although a guardian
  refused photo consent or never gave the separate AI-portrait consent.
- **Mitigation in code:** the module is off and fails closed (`assertModuleOn` in `authz.ts`: a
  failed flag read is "off"); `resultUrl` is always null, so no portrait can be shown
  (`wire.ts`).
- **What is left:** no consent is read anywhere today (`AGENTS.md`, "Known limits").
- **Condition the signer accepts:** MD-2 is built and tested before the module is switched on for
  any academy: both consents, every linked guardian, checked at request, at processing and at
  every read.

#### 2. A realistic image of a real child

- **Likelihood:** medium. **Impact:** high.
- **What can happen:** the model changes the child's face, age or body, produces something
  inappropriate, or the portrait is passed on as a real photograph.
- **Mitigation in code:** no prompt and no free text exist (`PORTRAIT_METHOD`); the provider is
  told only the method id (`PortraitInput.method`); the result must be an image from the product's
  own method (`checkPortraitResult`); a result is never shown in this row.
- **What is left:** no likeness, age or clothing check (MD-4); no coach review or guardian
  approval (MD-5); no "AI-made portrait" mark (MD-6). A generative model can still output
  something nobody asked for.
- **Condition the signer accepts:** no portrait is shown to anyone before the coach reviews it and
  the guardian approves it; every shown portrait carries the "AI-made portrait" mark; the chosen
  provider has its own safety filter switched on.

#### 3. Children's photos leaving the UAE, or kept by the provider

- **Likelihood:** low today (only the fake exists); high if a provider outside the UAE were added.
  **Impact:** high.
- **What can happen:** photos of children are processed or kept outside the UAE, used to train a
  model, or kept by the provider after a withdrawal.
- **Mitigation in code:** the allow-list holds only `fake` (`PORTRAIT_PROVIDER_ALLOW`); any other
  name is refused; the provider's handle is kept only so its copy can be deleted
  (`PortraitProvider.remove`, called by `purge.ts`).
- **What is left:** no provider in the UAE is chosen. Its terms, retention and training setting are
  unknown. EXIF location data is not stripped yet.
- **Condition the signer accepts:** a provider is added only after this assessment is signed, only
  if it processes in the UAE (owner, 14 Nov), with a data processing agreement read, no training on
  inputs and deletion by id; GPS EXIF is stripped from every photo before it is sent.

#### 4. Withdrawal does not reach every copy

- **Likelihood:** medium. **Impact:** high.
- **What can happen:** a guardian withdraws consent and the portrait, the photos or the provider's
  copy stay.
- **Mitigation in code:** `purgeAthletePortraits` deletes all of them and is safe to repeat; the
  rows go last so a failure part-way is retried rather than orphaning files.
- **What is left:** nothing calls the purge yet (MD-7); a new job can race it; a succeeded job keeps
  its photos with no time limit (open decision 2).
- **Condition the signer accepts:** MD-7 wires the purge to both consents' withdrawal, cancels live
  jobs first, and the retention of open decision 2 is set before switch-on.

#### 5. Staff reach

- **Likelihood:** low. **Impact:** medium.
- **What can happen:** a staff member asks for a portrait of a child outside their own branch.
- **Mitigation in code:** only owners and admins hold `mediaday.manage`.
- **What is left:** the athlete is not narrowed to the caller's reach.
- **Condition the signer accepts:** the key stays with owners and admins until reach narrowing
  exists (MD-5).

### Overall

With the conditions below met, the residual risk of running Media day for a pilot academy is
assessed as:

- [ ] Low  [x] Medium  [ ] High

Reasons:

- It makes realistic images of children's faces with generative AI; review and approval limit
  this, but a model can still produce something unexpected.
- Consent, review, approval, the mark and withdrawal (MD-2, MD-5, MD-6, MD-7) are not built.
- No provider in the UAE is chosen; until one is, Media day can't run for a real child.
- The branch's tests have not been run.
- No data protection lawyer has reviewed this assessment.

Conditions attached to going live:

1. The `mediaday` module stays off in `staging`, `staging-aws`, `prod` and `production-aws`; a Platform
   Operator switches it on for one pilot academy only, after this assessment is signed.
2. MD-2 (both consents checked at request, processing and read), MD-5 (coach review, then guardian
   approval; signed EXIF-free copies only), MD-6 (the "AI-made portrait" mark) and MD-7 (the
   withdrawal purge, with the race fixed) are built and their tests pass.
3. The branch's tests pass on the build box, including the isolation and erasure tests.
4. A provider in the UAE is chosen, its data processing agreement read, training off, deletion by
   id confirmed, its credentials a `secret()` set by a human; it is added to
   `PORTRAIT_PROVIDER_ALLOW` only then.
5. Open decisions 2 (retention) and 3 (public use) are decided before switch-on.
6. The privacy notice names AI portraits and the provider.
7. This assessment is reviewed by a data protection lawyer within 60 days of switch-on, with the AI
   assessment.
8. Review after the first 30 days of real use: requests, refusals, rejected portraits, withdrawals
   and any complaint.

Is consultation with a regulator, or further advice from counsel, needed before going live?

- [ ] No  [x] Yes, with: a data protection lawyer (not yet engaged; condition 7). No regulator
  consultation is planned.

Review date for this assessment: 30 days after Media day is first switched on for a pilot academy,
and on any change of provider, of where photos are processed, of the method (anything beyond kit,
light and background), of who may ask, or of who may see a portrait.

---

## Sign-off

By signing, the signatories confirm they have read this assessment, accepted the residual risks
and conditions above, and decided or accepted in writing each owner decision still open.

| Role | Name | Signature | Date |
| --- | --- | --- | --- |
| Manager of record, Figentra Technologies FZ-LLC | Qossai A A Alqawasmi | | |
| Product owner, who read this assessment and instructed its completion | Abdelrhman Kouta | | |
| Privacy contact | none engaged yet (see condition 7) | n/a | n/a |

Names and company details are copied from the sign-off block of
`apps/academorix/docs/src/internal/policies/dpia-academy-community.md`. The signature and date
cells are left for each person to complete themselves.
