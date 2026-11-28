# Vision pilot: one academy on the Doha CPU job

The Vision beta pilot (ACA-2506): match video analysis for ONE academy, on the CPU Cloud Run job in
Doha (GCP me-central1) only. Upload, analysis, outputs and coach review all happen in Doha; nothing
leaves Doha, so the pilot needs no GPU, no blur pass and no transfer assessment. Every other academy
stays on the global defaults (analysis off in production, runner `"fake"`).

Owner rulings this runbook follows (28 Nov 2026): stored data stays in Qatar (Doha, GCP me-central1);
the production GPU stays off globally; the GPU switch stays off until the Doha blur pass is in; **no
real children's footage anywhere: synthetic media only** until the owner says otherwise in writing.

Code: `services/coaching/video-analysis` (`runner-choice.ts`, `access.ts` `runnerChoice`, `runner.ts`
`runnerFor`); proven on the fake providers by `pilot-cpu-doha.test.ts`.

## 1. Before the first academy (once per environment)

Each of these is global and is set by a Platform Operator, never for one academy:

| Step | What | Who decides |
| --- | --- | --- |
| 1 | The Doha CPU job is wired in the environment (`services/lib/env-config.ts`, `docs/runbooks/gcp-vision.md`), with `VideoWorkerCallbackSecret` set and the Video Analytics allowance registered | CTO (infra) |
| 2 | The owner has signed the video DPIA, sections 1 to 17, for the CPU path (`docs/policies/dpia-video-analysis.md`); the Doha-only consent text version is live (DPIA 17.7 item 6) | Owner, counsel |
| 3 | `video.storage.provider` = `"gcs"` (global): the Doha bucket. In production only academies with `video.analysis` on can upload, so in practice only the pilot academy | Operator, after step 2 |
| 4 | `video.privacy.assessmentSigned` = on (global). It records the owner's signature: no academy can override it | Operator, after step 2 |

Never set for the pilot: `video.privacy.gpuTransferAssessed` and `video.gpu.usFallback` stay off
(global only; the GPU path is not part of the pilot). Staging first, always.

## 2. Switch on for one academy

Operator console → **Academies** → the academy → **Flags** (an academy's own overrides are on its
page; the platform page sets every academy at once, never use it for the pilot). Set, with the reason
"Vision pilot ACA-2506":

| Key (tenant override) | Value | Effect |
| --- | --- | --- |
| `video.analysis` | on | The video endpoints exist for this academy (off: every one answers not found) |
| `video.analysis.runner` | `cloudrun` | This academy's matches run on the Doha CPU job |

Only if the pilot scope says so, also: `video.analysis.playerStats` on (minutes, involvements, heat
maps), `video.analysis.calibration` on (venue pitch marks). Trial days, highlights and skills stay off
unless the owner adds them; if added, the same pattern (`video.trialDay` on and
`video.trialDay.runner` = `cloudrun`, and so on), each on the academy's page.

Never set `cloudrun-gpu` for the academy. The service refuses it anyway while the global
`video.privacy.gpuTransferAssessed` is off: an academy override can never turn the GPU on
(`runner-choice.ts` `gpuOverrideRefusal`). `batch` is refused outright.

**Check (synthetic clip only):** as the academy's coach, start an analysis for a fixture and upload a
synthetic clip. The match shows "Processing", then "Ready for review"; the job's runner is `cloudrun`
and its execution is in `me-central1`. As a coach of another academy, the video pages do not exist.

## 3. Consent checklist (before any real footage; synthetic media until the owner says)

For every child in a filmed squad, before the academy uploads anything real:

- [ ] **Roster consent:** the child's guardian gave both `video` and `video_analysis` (an athlete of
      18 or over gives them for themself), on the current Doha-only text version. A child without
      them is still filmed but stays an anonymous track: no shirt number is read for them, no
      suggestion, no numbers.
- [ ] **Opponents and visitors:** the academy told the opposing team and visitors that the match is
      recorded for coaching (the academy's own notice); they are never identified.
- [ ] **Trialists** (only if trial days are in scope): the trial registration carries the trial video
      consent (`trial-video-v1`) on the current text version; a session with no consented trialist is
      not analysed.
- [ ] **Photo and AI consent where relevant:** highlight reels need the `video` consent of everyone
      featured; AI summaries of a child's numbers (`ai.video.summaries`, off for the pilot) need the
      child's AI consent; skills challenges need `skills_challenges` (and `leaderboard_name` for a
      name on a board).
- [ ] The academy knows a withdrawal takes effect at once: the child's links, numbers and paths are
      removed and their number is no longer read.

## 4. Coach review before families see anything

- A finished analysis is **Ready for review**: only the team's coaches (and an owner or admin by the
  academy's policy, each view logged) can open it. Families see nothing.
- The coach checks the tracks and confirms who is who: a shirt number only ever suggests, and only for
  a consented athlete; the coach decides. Nothing links a body to a name automatically.
- Only **Approve** makes the numbers visible: each family then sees its own child's confident numbers,
  and the readings reach the child's development record. Before approval, no family read returns the
  match.
- A wrong result: the coach deletes the analysis (or tries it again); nothing reaches families.

## 5. Kill switch

Flags are read from the store on every request (no cache), so a switch takes effect on the next
request: **new work stops within one minute**.

| Scope | Do this | Effect |
| --- | --- | --- |
| One academy | 1. Cancel the academy's running analyses (as its coach, "Cancel this run"; or delete the match). 2. On the academy's page, set `video.analysis` back to the default (off) and `video.analysis.runner` back to the default (`fake`) | Within one minute every video endpoint of that academy answers not found and nothing new starts. A run already going and not cancelled may finish within its attempt (about 3x the video's length, at least 15 minutes); its result waits for review and no family sees it, because nobody can approve it while analysis is off |
| Every academy | Set the global `video.privacy.assessmentSigned` off (and, if needed, the academy overrides as above) | Within one minute no Cloud Run job can be chosen for any academy and the Doha bucket refuses every call but deletion. A running job can no longer get read or upload links: it fails within 15 minutes (the link life) and the 10-minute poll settles it |

Turning a switch back on needs the same people as section 1 or 2. Write the reason in the override.

## 6. What is logged

- **Flag changes:** every override with who, when, the reason and the before / after values (config's
  history); a one-academy override is also in that academy's audit log (`feature_flag.overridden`).
- **Analyses:** the audit log records each upload (`video_match.uploaded`, with the runner), approval,
  identity change and deletion; ids and counts only, never a frame.
- **Jobs:** each `video_jobs` row keeps the runner, status, error code, compute seconds, the Cloud Run
  execution name (its region) and the consent snapshot it ran under (ids, shirt numbers and a count,
  never a name).
- **Views:** an owner's or admin's view of a team's video is audited (`record.viewed`) and appears in
  the family's access log for the consented children.
- **Worker:** Cloud Logging for the job, in me-central1: step names and error codes only, never a URL,
  a spec field, a number from the result or any video content. Service warnings carry job ids and
  codes.

## 7. The data path

1. The coach's browser uploads the video straight to the Doha bucket (`raw/<academy>/video/<file>`,
   GCP me-central1) through short signed links; the raw video is kept 30 days.
2. The Doha CPU Cloud Run job (me-central1) reads the original through 15-minute signed links, works on
   it in memory and writes its result to `derived/<academy>/<job>/<attempt>/` through create-only signed
   links; the result is loaded into the backend's database (Doha) and the job's objects are removed.
3. The coach reviews and approves in the console; families see their own child's numbers.
4. Nothing of the video, a frame or a result leaves Doha. The analysis says nothing about another
   processing place (`processedIn` is empty for the Doha job).

**The GPU path is not part of the pilot.** A GPU job (EU, with a US fallback) reads only a head-blurred,
soundless copy made first in Doha by the blur pass, never the original, and only after the blur pass
is proven, counsel has answered DPIA section 17b and the owner has switched the global GPU switch on.
None of that is needed or set for the pilot.
