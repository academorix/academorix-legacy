# Design — Spec 059 Showcase

Built in ACA-2483 (follow-up to ACA-896). `requirements.md` sets the rules, `decisions.md` the answers,
ADR 0082 the placement and the renderer. This file says how the build keeps each rule.

## Shape

| Part | Where | What |
| --- | --- | --- |
| Rules | `packages/academorix/domain/src/core/site/showcase.ts` | formats, kinds, layouts, the per-destination consent check, the name check, job states, output naming, download, retention, allowance |
| Service | `services/comms/showcase` | pieces, pictures, render queue, worker, still renderer, outputs, publish, download, take-down, retention, erasure |
| Files | `services/platform/files` | purpose `showcase_output` (private, signed only through Showcase); `showcaseLibrary`, `libraryMediaShown`, `libraryMediaContent`, `takeDownShowcaseOutputs`, `holdShowcaseOutputs`, `copyShowcaseOutput` |
| Community | `services/community/community/src/modules/feed/services/showcase-bridge.ts` | a photo's tags and audience, removing a post made from an output, which posts still stand |
| Development | `services/academorix/development/src/modules/development/actions/media-library.action.ts` | the athlete a goal photo belongs to |
| API | `packages/academorix/api` `showcase.ts`, `http/routes-showcase.ts`, `react/showcase.tsx` | the contract, the routes, the hooks |
| Console | `apps/academorix/console/src/components/dashboard/showcase` | home, editor, output, render queue (`/marketing/showcase…`) |

## Data

All tables are tenant-owned, RLS ENABLE + FORCE (migration 1). No byte, URL or name is stored.

- `pieces`: kind (`clip` · `collage` · `photo_set`), layout, title, formats, languages, destinations, words per
  language (heading, line, ribbon), caption and alt text per language, `athlete_ids` (shown) and
  `inherited_athlete_ids` (carried by the pictures), the "no athletes shown" confirmation with who and when. A check
  constraint keeps a piece that shows someone from also saying "no athletes shown".
- `piece_sources`: library file id, purpose, owner record, position, a clip scene's seconds, `taken_down_at`.
- `render_jobs`: one format × one language; the layer list at queue time (`spec`: picture ids, words, athletes);
  state, attempts (at most 3), closed failure word, `counted`. One live job per piece, format and language.
- `outputs`: one per file (a photo set: one per slide); file id, state (`ready` · `published` · `taken_down`),
  athlete count, destination, the community post id, the take-down reason.
- `showcase_output_sources`: every picture and every athlete an output carries; the take-down reads it.
- `handoffs`: what a take-down still owes (files hide, community removal, a review hold or its release), retried every 15 minutes.

Database functions (bypass on for one statement, ids only): `showcase_claim_job(per_tenant)`,
`showcase_tenants()`, `showcase_tenants_of_user(uid)`.

## The check (requirements 1.4, 2, 3, 4.3)

`checks.ts` `evaluatePiece` runs at each moment: adding a picture, saving, queueing, publishing, reading the
outputs; the worker runs its own copy before it renders (`worker.ts` `recheck`). It reads live:

1. which pictures the library lists now (`files.libraryMediaShown`: clean, attached, not hidden, its owner's consent
   check passing); a failed read lists nothing;
2. the athletes each picture carries (`community.communityMediaTags`, `development.goalPhotoAthletes`) — added to
   the piece and never removable except by removing the picture;
3. every athlete's facts (`people.athleteFacts`, `safety.mediaConsents`): photo needs people's every-guardian yes and
   no explicit Consent Centre no; a video format needs an explicit Video yes; the website an explicit Marketing yes;
4. the words (title, heading, line, ribbon, caption, alt text, every language) against the roster
   (`showcaseNamesInText`: first name, last name, the "Sara A." form and initials, on normalised en / ar / ru text);
   an unreadable roster counts as a name.

The answer is codes and counts (`ShowcaseCheck`), per destination; the console words them and names athletes only
from the roster the member may already read.

## Render (requirement 5)

- Queueing (`POST /showcase/pieces/:id/render`) refuses with `showcase_refused` and a count unless the whole check
  passes, then creates one job per format × language with the layer list of ids and words.
- The worker (cron, every minute) claims one job at a time across academies, at most
  `showcase.render.concurrency` rendering per academy, checks again, reads the pictures' derived bytes, renders in
  memory (`StillRenderer`: sharp, PNG, no EXIF / XMP / IPTC, file name `showcase-<output id>-<format>.png`), stores
  each file as `showcase_output` owned by its output, and in one transaction records the outputs with what they
  carry and settles the job as done and counted. A renderer error is retried twice after a wait; a refusal never is;
  a failed job is never counted. Video formats: `VIDEO_RENDERER` false until the Remotion adapter (ADR 0082).
- The month (`showcase.render.monthlyAllowance`) never stops rendering; owners and admins see 80% and 100%.

## Outputs and publishing (requirement 3)

- Every read of a piece's outputs checks each file again (its pictures listed, every athlete's consent for its
  format and destination) and signs only those for 5 minutes; anything else shows why, never the file.
- Publishing (`showcase.publish`, restricted) checks everything again, needs the language's alt text, keeps the
  audience at or below each picture's own (a community photo's post audience, a goal photo's athlete node), copies
  the files into `community_media` copies that remember their source, and posts them as the Publisher through
  `community.createPost`, so the community's own tag, consent, audience and moderation gates run.
- Download: only an output with nobody in it (`showcaseDownloadAllowed`), by a Publisher, audited.
- Never a social channel, Buffer, email attachment, push or third party.

## Take-down (requirement 6)

`takedown.ts`: `safety.consent-changed` (a no for photo, video or marketing) and `people.athlete-updated` (photo
consent gone, archived) sweep the academy at once; a cron sweeps every academy every 5 minutes for everything else
(a library take-down, a removed or held community post, a lost event). For each output: a picture unlisted →
`source_taken_down`; an athlete refused for its format and destination → `consent_withdrawn` / `athlete_archived`;
its community post not standing → `post_removed`. The output is taken down at once (signed for nobody), live jobs
using it are taken down, drafts mark the picture taken down, and the hand-offs run: files hides the output's file and
every copy (`takeDownShowcaseOutputs`, objects deleted after `files.media.takedownDays`), the community removes the
post through its removal path. A failed hand-off is retried every 15 minutes. Owners and admins get the fixed
sentence; the audit records the reason code and ids. A sweep that can't read the library acts on nothing that run.

Nothing past a cap is read as gone: files and community answer at most 500 ids a call, so every list (library items,
posts standing, posts under review) is asked in chunks of 500 and one failed chunk fails the run; people answers at
most 5,000 athletes, so an athlete missing from a list that reached the cap is unknown, never `athlete_archived`.

Review hold (requirement 6.6, spec 055 CD-19): the sweep asks community which posts made from taken-down outputs are
under review (`showcasePostsUnderReview`: an open report, a child-safety hold, an escalation to the safeguarding lead
no decision has closed; removed or not). Such an output is held: `review_held_at` is set (retention never deletes the
row) and the `files_hold` hand-off has files keep the objects of its file and every copy out of the `media_takedown`
cleanup (`holdShowcaseOutputs`). When the review closes, `files_release` lets them go `files.media.takedownDays` from
the close and the row goes 30 days after it. Community not answering changes no hold and deletes no row that run. The
post id stays on the output after the post's removal for this. A safeguarding case reaches an output through the post
it was escalated from; an output never published has no post, report or case that can point at it.

## Permissions, flag, audit, notices, retention

- `showcase.edit` (owners and admins through `*`; a marketing role if the academy makes one) and restricted
  `showcase.publish` (named in the owner and admin bundles; stripped from support access; never `*` or an API key).
- Module flag `showcase`: off in production, on in staging; every endpoint answers `showcase_module_off` while off
  and the console route is gated by the module and by the console area (`showcase.edit`).
- Audit: `showcase_piece.*`, `showcase_render.*`, `showcase_output.published|downloaded|taken_down` with ids,
  formats, destinations, reason codes and counts only.
- Notices (staff category, fixed sentences, ids only): render ready, render failed, piece taken down.
- Retention (daily): unpublished outputs 30 days, taken-down output rows 30 days after (never while held for a
  review; 30 days after the review closes), drafts 180 days untouched.
- Erasure: tenant erasure deletes every table; member erasure clears who made, changed, queued or published.

## Console (requirement 8)

Boards `ProductionHome`, `ProductionEditor`, `ProductionCollage`, `ProductionOutput`, `ProductionQueue`
(`showcase-canvas`). `ProductionClip` (cutting a moment from match video) is not built: SC-3 rules video sources out
of v1, and the clip kind itself waits for the video renderer. Every picture slot is the one `MediaPicker`
(`ShowcaseMediaPicker`, the library as Showcase reads it; no upload). Strings in en, ar, ru and the other full
catalogues; RTL in the Arabic words and preview; accessible labels on every icon button.

## What waits for the owner

- SC-1: the Remotion company licence (then the video adapter beside `StillRenderer` and `VIDEO_RENDERER`).
- SC-6: the website's News destination (`WEBSITE_ENABLED`).
- SC-9: signing `apps/academorix/docs/src/internal/policies/dpia-showcase-addendum.md`, then switching `showcase` on per academy.
